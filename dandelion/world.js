// What every part of the page needs to know. main.js keeps it up to date.

export const world = {
  time: 0,        // seconds since the page opened
  width: 0,       // of the window, in CSS pixels
  height: 0,
  bottom: 0,      // of the picture: on phones it goes on behind the browser's bar
  wide: true,     // headline at the bottom (true) or at the top (false)
  calm: false,    // the visitor asked for less motion
  night: false,   // dark mode
  accent: [1, 0.42, 0], // the second ink: red, green and blue of --accent in style.css
  view: null,     // from the keyboard's own measurements to the screen, see keyboard.js
  headline: { x: 0, y: 0, size: 100, top: 0, bottom: 0 }, // x, y: start of the baseline
  logoBottom: 0,
};
