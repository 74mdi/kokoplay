# Design rules

Short version: one screen of chrome around the video, nothing that competes with the picture.

- **Type.** System UI for text, monospace for timecodes and numbers. Sizes 11–14 px; the player title is 13 px. Nothing bolder than 550 except the home headline.
- **Shape.** 2–5 px radii. Sharp corners on controls, one 4 px rule on the drop zone. No pills, no floating cards, no shadows except menus.
- **Colour.** One neutral ramp per theme (dark, light, black). No accent colour: the video is the colour. No gradients, no glow, no glass.
- **Space.** Compact rows (28–32 px controls). The home screen is left aligned, never a centred hero.
- **Chrome.** Two thin bars, top and bottom. They fade out while playing and come back on any pointer movement, key press or pause. Hover never hides information the user needs.
- **Motion.** 120–180 ms ease-out on chrome, menus and panel. Nothing loops, nothing bounces. `prefers-reduced-motion` cuts it to zero.
- **Touch.** 36 px targets on small screens, tap to play, double tap to fullscreen, drag on the bar to seek, swipe on the right half for volume.
- **Accessibility.** Every control is a real button with a label, the scrubber is a slider with values, focus rings are 2 px, captions are announced politely, and the whole player works with the keyboard alone.
