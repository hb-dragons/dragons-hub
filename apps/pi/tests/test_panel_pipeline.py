"""Tests for the Panel2Net transformation pipeline.

The fixture is a live capture from the Stramatel 452 M with the SC24 shot-clock
module connected — the hardware currently in the hall. It is shared with the
API's decoder tests, so both sides of the wire are exercised against the same
bytes.
"""

import binascii
import os

import pytest

import panel_pipeline

FIXTURE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    'api', 'src', 'services', 'scoreboard', '__fixtures__',
    'segment-sc24-connected.bin',
)

# Every SC24 main scoreboard block starts with this signature. 0x20 is its third
# byte, which is what made stripping ASCII spaces from the raw serial bytes
# destroy the whole stream.
SC24_SIGNATURE = bytes.fromhex('c30020f6')

HEX_ALPHABET = set(b'0123456789ABCDEF')


@pytest.fixture(scope='module')
def capture():
    with open(FIXTURE, 'rb') as f:
        return f.read()


def test_fixture_is_the_expected_capture(capture):
    assert len(capture) == 5553
    # Every 0x20 in the capture is the third byte of the frame signature.
    assert capture.count(b' ') == 68
    assert capture.count(SC24_SIGNATURE) == 68


def test_to_hex_preserves_space_bytes():
    raw = bytes.fromhex('00f8e1c30020f6fb')
    assert panel_pipeline.to_hex(raw) == b'00F8E1C30020F6FB'


def test_to_hex_passes_ascii_hex_panels_through():
    assert panel_pipeline.to_hex(b'F83320') == b'F83320'


def test_replay_forwards_every_frame_with_its_signature_intact(capture):
    bodies = list(panel_pipeline.replay(capture))

    assert len(bodies) == 44
    intact = [b for b in bodies if SC24_SIGNATURE in binascii.unhexlify(b)]
    assert len(intact) == 44


def test_replay_posts_hex_text_the_api_can_parse(capture):
    for body in panel_pipeline.replay(capture):
        assert set(body) <= HEX_ALPHABET
        assert len(body) % 2 == 0


def test_remainder_carries_a_split_frame_into_the_next_read():
    # A frame straddling a read boundary must survive: the tail of one read is
    # carried into the next rather than dropped.
    first = bytes.fromhex('00f8e1c30020f6fb') + b'\x9f' * 20 + b'\xe5'
    second = bytes.fromhex('00f8e1c30020f6fb') + b'\x9d' * 20 + b'\xe5'
    # The read boundary falls five bytes into the second frame, so its head
    # arrives on one read and its terminator on the next.
    bodies = list(panel_pipeline.replay(first + second, chunk_size=len(first) + 5))

    assert [binascii.unhexlify(b) for b in bodies] == [first, second]


# The panel sends one ~60-byte frame every 100 ms, and the serial read times
# out after 100 ms, so a read boundary regularly lands inside a frame. A read
# holding only the head or only the tail of a frame used to count as "panel not
# recognised": both halves were thrown away, and four in a row sent the reader
# walking through every baudrate, a blackout of 2.5 to 10 s. On 2026-12-11 that
# happened 103 times in 12 minutes.

def test_a_read_with_only_the_head_of_a_frame_waits_for_the_rest():
    head = bytes.fromhex('00f8e178fcc30020f6fb') + b'\x9f' * 10
    tail = b'\x9f' * 10 + b'\xe5'

    first = panel_pipeline.classify(head)
    assert first.panel == panel_pipeline.INCOMPLETE
    assert first.body == b''
    assert first.should_post is False

    second = panel_pipeline.classify(tail, first.remainder_hex)
    assert second.panel == 'stramatel-segment'
    assert binascii.unhexlify(second.body) == head + tail


def test_a_read_with_only_the_tail_of_a_frame_does_not_count_against_the_panel():
    # The reader starts mid-frame after every open or flush.
    tail = b'\x9f' * 10 + b'\xe5'
    frame = bytes.fromhex('00f8e178fcc30020f6fb') + b'\x9d' * 20 + b'\xe5'

    first = panel_pipeline.classify(tail)
    assert first.panel == panel_pipeline.INCOMPLETE

    second = panel_pipeline.classify(frame, first.remainder_hex)
    assert second.panel == 'stramatel-segment'
    # The headless tail is dropped; the whole frame goes out.
    assert binascii.unhexlify(second.body) == frame


@pytest.mark.parametrize('chunk_size', [7, 20, 37, 59, 60, 61, 128])
def test_no_frame_is_lost_wherever_the_read_boundaries_fall(capture, chunk_size):
    sent = binascii.unhexlify(b''.join(panel_pipeline.replay(capture, chunk_size)))
    assert sent.count(SC24_SIGNATURE) == capture.count(SC24_SIGNATURE)


def test_a_stream_that_never_forms_a_frame_is_still_unrecognised():
    # Wrong baudrate: bytes keep coming and never match. Waiting is bounded, so
    # the reader can still fall back to walking the baudrate.
    remainder = b''
    panels = []
    for _ in range(40):
        result = panel_pipeline.classify(b'\x01\x02\x03\x04' * 16, remainder)
        remainder = result.remainder_hex
        panels.append(result.panel)
    assert None in panels
    assert len(remainder) <= panel_pipeline.MAX_PENDING_CHARS


def test_legacy_stramatel_branch_needs_a_terminator():
    # 'F83320' present, no '0D' anywhere in the hex text: rfind returns -1, and
    # -1 is truthy, so a bare `rfind(...)` guard let this through.
    result = panel_pipeline.classify(bytes.fromhex('f83320ffff'))
    # No terminator yet: not a frame of this panel, just an unfinished read.
    assert result.panel == panel_pipeline.INCOMPLETE
    assert result.should_post is False


def test_swisstiming_branch_needs_a_terminator():
    result = panel_pipeline.classify(bytes.fromhex('0254ffff'))
    # No terminator yet: not a frame of this panel, just an unfinished read.
    assert result.panel == panel_pipeline.INCOMPLETE


def test_legacy_stramatel_branch_posts_hex_not_raw_bytes():
    raw = bytes.fromhex('f833204142430d')
    result = panel_pipeline.classify(raw)

    assert result.panel == 'stramatel'
    assert result.should_post is True
    assert set(result.body) <= HEX_ALPHABET
    assert result.body.startswith(b'F83320')


def test_segment_branch_posts_the_frame_as_hex():
    raw = bytes.fromhex('00f8e1c30020f6fb') + b'\x9f' * 20 + b'\xe5'
    result = panel_pipeline.classify(raw)

    assert result.panel == 'stramatel-segment'
    assert result.should_post is True
    assert binascii.unhexlify(result.body) == raw


def test_unrecognised_panel_drops_the_remainder():
    garbage = b'\x01\x02\x03\x04' * (panel_pipeline.MAX_PENDING_CHARS // 8 + 1)
    result = panel_pipeline.classify(garbage)
    assert result.panel is None
    assert result.should_post is False
    assert result.body == b''
    assert result.remainder_hex == b''


def test_headers_carry_exactly_one_content_type():
    headers = panel_pipeline.build_headers('dragons-1', 'secret')

    content_types = [k for k in headers if k.lower() == 'content-type']
    assert content_types == ['Content-Type']
    assert headers['Content-Type'] == 'text/plain'
    assert headers['Device_ID'] == 'dragons-1'
    assert headers['Authorization'] == 'Bearer secret'


# --- upload queue -----------------------------------------------------------
#
# The serial reader and the HTTPS uploader are decoupled by this queue. Before
# it existed the single loop blocked on every POST, so any round-trip above
# 67 ms (128 bytes at 19200 baud) left the serial buffer growing until it was
# flushed: the server saw data up to a second old, then lost a second of it.

def test_queue_hands_over_everything_read_since_the_last_post():
    q = panel_pipeline.UploadQueue()
    q.put(b'00F8E178FCC3E5')
    q.put(b'00F8E1F0FCC3E5')
    # Frame-aligned bodies concatenate into one body the API walks frame by frame.
    assert q.take(timeout=0) == b'00F8E178FCC3E5' + b'00F8E1F0FCC3E5'
    assert q.take(timeout=0) == b''


def test_queue_drops_the_oldest_bodies_when_the_upload_falls_behind():
    q = panel_pipeline.UploadQueue(max_chars=30)
    q.put(b'A' * 14)
    q.put(b'B' * 14)
    q.put(b'C' * 14)
    # Newest wins: a stalled upload must never make the next POST carry stale
    # state ahead of fresh state.
    assert q.take(timeout=0) == b'B' * 14 + b'C' * 14
    assert q.dropped == 1


def test_queue_keeps_a_single_body_larger_than_the_cap():
    q = panel_pipeline.UploadQueue(max_chars=10)
    q.put(b'A' * 14)
    assert q.take(timeout=0) == b'A' * 14


def test_queue_cap_fits_the_api_body_limit():
    # The ingest route rejects bodies over 8 KiB.
    assert panel_pipeline.UploadQueue().max_chars < 8 * 1024


def test_queue_ignores_empty_bodies():
    q = panel_pipeline.UploadQueue()
    q.put(b'')
    assert q.take(timeout=0) == b''


def test_queue_take_wakes_up_when_a_body_arrives():
    import threading
    q = panel_pipeline.UploadQueue()
    threading.Timer(0.05, q.put, args=(b'00F8E1C3E5',)).start()
    assert q.take(timeout=5) == b'00F8E1C3E5'


class FakeUpload:
    """Scripted stand-in for the HTTPS POST."""

    def __init__(self, queue, outcomes):
        self.queue = queue
        self.outcomes = list(outcomes)
        self.sent = []
        self.slept = []

    def post(self, body):
        self.sent.append(body)
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def sleep(self, seconds):
        self.slept.append(seconds)


def test_upload_once_posts_what_is_queued():
    q = panel_pipeline.UploadQueue()
    fake = FakeUpload(q, [200])
    q.put(b'00F8E1C3E5')
    state = panel_pipeline.UploadState()
    assert panel_pipeline.upload_once(q, fake.post, state, fake.sleep, timeout=0) == 200
    assert fake.sent == [b'00F8E1C3E5']
    assert state.fail_streak == 0


def test_upload_once_does_nothing_when_the_queue_is_empty():
    q = panel_pipeline.UploadQueue()
    fake = FakeUpload(q, [])
    state = panel_pipeline.UploadState()
    assert panel_pipeline.upload_once(q, fake.post, state, fake.sleep, timeout=0) is None
    assert fake.sent == []


def test_a_failed_post_is_not_retried_with_the_stale_body():
    # Resending the body that just timed out would put old state on screen
    # after newer state. The next POST carries whatever was read meanwhile.
    q = panel_pipeline.UploadQueue()
    fake = FakeUpload(q, [OSError('timed out'), 200])
    state = panel_pipeline.UploadState()
    q.put(b'OLD')
    assert panel_pipeline.upload_once(q, fake.post, state, fake.sleep, timeout=0) is None
    q.put(b'NEW')
    assert panel_pipeline.upload_once(q, fake.post, state, fake.sleep, timeout=0) == 200
    assert fake.sent == [b'OLD', b'NEW']
    assert state.fail_streak == 0


def test_upload_backs_off_after_repeated_failures():
    q = panel_pipeline.UploadQueue()
    fake = FakeUpload(q, [500, OSError('down'), 401, 500, 500, 200])
    state = panel_pipeline.UploadState()
    for _ in range(5):
        q.put(b'X')
        panel_pipeline.upload_once(q, fake.post, state, fake.sleep, timeout=0)
    assert state.fail_streak == 5
    assert fake.slept == [panel_pipeline.FAIL_BACKOFF_SECONDS]
    q.put(b'X')
    panel_pipeline.upload_once(q, fake.post, state, fake.sleep, timeout=0)
    assert state.fail_streak == 0

