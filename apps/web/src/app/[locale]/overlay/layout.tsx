// OBS browser-source loads this URL. Body must be transparent so the
// scoreboard composites cleanly over the gameplay capture. No navbar,
// no global chrome, no padding from /[locale]/(public) layouts.
export default function OverlayLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // `dark` pins the surface tokens for both graphics: they sit on a video
    // picture and must not follow the colour scheme of whatever loads the page.
    // `text-foreground` re-reads the text colour under those tokens; without it
    // the clock cell inherits the body's light-scheme colour.
    <div className="dark h-screen w-screen flex bg-transparent text-foreground">
      {children}
    </div>
  );
}
