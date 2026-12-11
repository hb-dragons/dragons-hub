# Protoype for Panel2Net
# Reads serial data and pushes it via HTTP POST onto the net
# runs on Raspberry Pi
# Thomas Kohler (C) 2017/2018
# Version 1.4 / 10-05-2018

# imports
import os
import serial
from serial import SerialException

import http.client
import ssl
import logging
import urllib.request, urllib.parse, urllib.error
import time
import random
import threading

import panel_pipeline

# Resolve sibling files relative to this script so it works under any user account
SCRIPT_DIR = os.path.dirname(os.path.realpath(__file__))
ID_FILE  = os.path.join(SCRIPT_DIR, 'Panel2Net.id')
KEY_FILE = os.path.join(SCRIPT_DIR, 'scoreboard.key')

# THIS RETRIEVES THE UNIQUE DEVICENAME IN PANEL2NET.ID
Device_ID = ''
try:
    with open(ID_FILE, 'r') as f:
        for line in f:
            if line.startswith('Device_ID'):
                Device_ID = line[10:].strip()
except OSError:
    # If unique device name not given, try first with processor serial, then with random number
    try:
        with open('/proc/cpuinfo', 'r') as f:
            for line in f:
                if line.startswith('Serial'):
                    Device_ID = line[20:26]
    except OSError:
        # if no serial number could be picked up, then take a random number
        Device_ID = "SB_" + str(random.randint(100000, 999999))

print("Hello. I'm Scorebug: " + Device_ID)

# Load the bearer key (provisioned out-of-band, file mode 0600)
SCOREBOARD_KEY = ''
try:
    with open(KEY_FILE, 'r') as kf:
        SCOREBOARD_KEY = kf.read().strip()
except OSError:
    print('scoreboard.key missing at ' + KEY_FILE + ' — refusing to start')
    raise SystemExit(1)
if not SCOREBOARD_KEY:
    print('scoreboard.key is empty — refusing to start')
    raise SystemExit(1)

# Configuration Data (later to be put in Panel2Net.conf)
# SerialPort: Name of RPi serial port receiving the panel data
SerialPort = '/dev/ttyACM0'
# BaudRate: Serial port speed (Baud, Default will be adjusted later)
BaudRate = 19200
# PackageByTime: Time Duration until a package is closed
# and sent off (seconds)
PackageByTime = 0.1
# PackageByLength*	Length (in bytes) of data input
# until a package is closed and handed to the uploader
PackageByLength = panel_pipeline.READ_SIZE

# RequestMode: GET or POST
RequestMode = 'POST'
# RequestServer: Server IP or Name (Amazon EC2)
RequestServer = 'api.app.hbdragons.de'
# RequestPort: Port over which HTTP request is being placed
RequestPort = 443
# RequestURL (Default)
RequestURL = '/api/scoreboard/ingest'
# RequestTimeOut: how long to wait for an answer before aborting (seconds).
# A POST that has not come back by then carries state too old to show; the
# uploader drops it and sends what the reader has queued since.
RequestTimeOut = 5
# Number of Retries before attempting to switch baudrate  
ReadRetry = 3
# MaxBuffer before flushing (in order to avoid buffer overflow)
BufferMax = 2000

# LogFileName: Name of LogFile
LogFileName = '/tmp/Panel2Net.log'
# LogFileSize Maximum Size of LogFile (in Mbytes)
LogFileSize = 10
# LogLevel	Minimum Severity Level to be logged (see severity in Logs)
LogLevel = 'E'

logging.basicConfig(level=logging.DEBUG,
                    format='%(asctime)s %(levelname)s %(message)s',
                    filename=LogFileName,
                    filemode='w')

# Persistent HTTPS connection — reused across POSTs so each one does not pay a
# fresh TLS handshake. Only the uploader thread touches it. The socket is
# recreated after any transport error.
ssl_context = ssl.create_default_context()
http_conn = None


def close_http_conn():
    global http_conn
    if http_conn is not None:
        try:
            http_conn.close()
        except Exception:
            pass
        http_conn = None


def post_frame(body):
    # One attempt on the persistent connection. A stale transport (server closed
    # keep-alive, network blip, timeout) raises; the connection is dropped and
    # the uploader's next POST opens a new one with newer data. The response
    # body is always drained so the keep-alive socket is ready for the next
    # POST — without this, reuse raises ResponseNotReady.
    global http_conn
    started = time.time()
    try:
        if http_conn is None:
            http_conn = http.client.HTTPSConnection(
                RequestServer, RequestPort, timeout=RequestTimeOut, context=ssl_context,
            )
        headers = panel_pipeline.build_headers(Device_ID, SCOREBOARD_KEY)
        http_conn.request("POST", RequestURL, body, headers)
        reply = http_conn.getresponse()
        reply.read()
    except (http.client.HTTPException, OSError) as exc:
        close_http_conn()
        logging.error("POST failed after " + str(int((time.time() - started) * 1000))
                      + " ms: " + str(exc))
        raise
    elapsed_ms = int((time.time() - started) * 1000)
    if reply.status == 200:
        logging.debug("POST 200, " + str(len(body)) + " chars, " + str(elapsed_ms) + " ms")
    else:
        logging.error("POST " + str(reply.status) + " " + str(reply.reason)
                      + ", " + str(elapsed_ms) + " ms")
    print("\r#: " + str(upload_state.request_count + 1) + ", Bd: " + str(BaudRate)
          + ", HT: " + str(elapsed_ms) + " ms: " + str(reply.status)
          + ", dropped: " + str(upload_queue.dropped), end='          ', flush=True)
    return reply.status


# The serial loop below never waits on the network: it puts each extracted frame
# on this queue and the uploader thread sends whatever has accumulated. See
# panel_pipeline.UploadQueue for why the two are decoupled.
upload_queue = panel_pipeline.UploadQueue()
upload_state = panel_pipeline.UploadState()


def upload_forever():
    while True:
        try:
            panel_pipeline.upload_once(upload_queue, post_frame, upload_state, time.sleep)
        except Exception as exc:
            # upload_once already swallows POST errors; this is the last line of
            # defence so the thread cannot die and leave the reader talking to
            # nobody.
            logging.error("uploader error: " + str(exc))
            time.sleep(1)


threading.Thread(target=upload_forever, name='uploader', daemon=True).start()


ser = serial.Serial()
ser.port = SerialPort
ser.baudrate = BaudRate
ser.bytesize = serial.EIGHTBITS
# number of bits per bytes
ser.parity = serial.PARITY_NONE
# set parity check: no parity
ser.stopbits = serial.STOPBITS_ONE
# number of stop bits
ser.timeout = PackageByTime
# non-block read
ser.xonxoff = False
# disable software flow control
ser.rtscts = False
# disable hardware (RTS/CTS) flow control
ser.dsrdtr = False
# disable hardware (DSR/DTR) flow control
ser.writeTimeout = 2
# timeout for write

while True:
    try:
        print ("Initializing")
        ser.close()
        ser.open()
        if ser.isOpen():
            try:
                ser.flushInput()
                # flush input buffer, discarding all its contents
                ser.flushOutput()
                # flush output buffer, aborting current output
                # and discard all that is in buffer
                print ("Port Opening")
                # Initialise RetryCounter
                RetryCount = 0
                # Initialise Variable to take remainder string
                remainder_hex = b''
        
                while True:
                    # If the BufferSize is larger than defined BufferMax then flush to avoid buffer overflow
                    # print("BufferSize: " + str(ser.inWaiting()) + ", BufferMax: " + str(BufferMax))
                    if ser.inWaiting() > BufferMax:
                        print ("\n>>> Buffer limit exceeded. Flushing buffer")
                        ser.flushInput()
                        ser.flushOutput()
                        remainder_hex = b''

                    # Read from Serial Interface
                    response = ser.read(PackageByLength)
    
                    if len(response) > 0:
                        # In case there is something coming down the serial path
                        logging.debug(response)

                        # Normalise, split into frames and decide whether this
                        # one is ours to forward. See panel_pipeline.py.
                        frame = panel_pipeline.classify(response, remainder_hex)
                        remainder_hex = frame.remainder_hex
                        response = frame.body
                        should_post = frame.should_post

                        if frame.panel == panel_pipeline.INCOMPLETE:
                            # Part of a frame: wait for the next read. Neither a
                            # recognised panel nor a failed attempt.
                            pass
                        elif frame.panel is not None:
                            RetryCount = 0
                        else:
                            # if not known format found, then retry as long there are retries left, otherwise change baudrate
                            if RetryCount < ReadRetry:
                                RetryCount += 1
                                print("\n>>> Panel not recognized. Retry #" + str(RetryCount))
                            else:    
                                # Closing Serial Interface to Change Baudrate
                                ser.close()
                                # Switch Baudrate
                                if BaudRate == 9600:
                                    BaudRate = 19200
                                elif BaudRate == 19200:
                                    BaudRate = 38400
                                elif BaudRate == 38400:
                                    BaudRate = 57600
                                elif BaudRate == 57600:
                                    BaudRate = 115200
                                elif BaudRate == 115200:
                                    BaudRate = 1200
                                elif BaudRate == 1200:
                                    BaudRate = 2400
                                elif BaudRate == 2400:
                                    BaudRate = 4800
                                elif BaudRate == 4800:
                                    BaudRate = 9600
                                else:
                                    BaudRate = 9600

                                # Set new Baudrate and re-open Serial Interface
                                ser.baudrate = BaudRate
                                ser.open()
                                print("\n>>> Panel not recognized. Changing Baudrate to " + str(BaudRate))

                            # Flush Buffers and Read to clean previous data
                            ser.flushInput()
                            ser.flushOutput()
                            response = ser.read(PackageByLength)
                            response = b''
                            remainder_hex = b''

                        # End Evaluation Block

                        if response != b'' and should_post:
                            # Hand the frame to the uploader thread. No network
                            # I/O happens on this thread.
                            upload_queue.put(response)

                    else:
                        # In case nothing is coming down the serial interface
                        print ("\rWaiting for serial input...", end='          ', flush=True)
  
            # in case that the Serial Read fails
            except Exception as e1:
                print("error communicating...: " + str(e1))
                logging.error("error communicating...: " + str(e1))

        else:
            print("Port Opening Failed... trying again in 5 seconds")
            time.sleep(5)
            ser.close()
    
    except SerialException:
        print("No port connected... trying again in 5 seconds")
        time.sleep(5)
