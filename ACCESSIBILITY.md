# Accessibility

The aim is [WCAG 2.2](https://www.w3.org/TR/WCAG22/), level AA. Controls follow the
[ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/). This has not been checked by an outside expert.

## What you can expect

- **Keyboard.** Everything works without a mouse, focus is always visible, and it does not get lost when a
  button disappears. The buttons under an answer count as one stop for Tab, and the arrow keys move inside.
- **Screen readers.** The start and end of an answer are announced, not every word. States such as "Done" or
  "Failed" are text, never only a colour or a picture.
- **Charts.** Every chart has a button that brings the table back. The arrow keys move through a line, and each
  value is read out with its label.
- **Seeing.** Light and dark, with your accent colour made darker or lighter where text needs it. Text follows
  the size of your page.
- **Movement.** Animations stop when someone asks their system for less movement.

## How it is checked

On every change, in Chromium, Firefox and WebKit, the engine of Safari: the demo and real recorded answers are searched with
[axe](https://github.com/dequelabs/axe-core) for problems with WCAG 2.2 A and AA, in light and dark and on a
narrow screen. More tests cover the keyboard, focus and announcements.

A tool finds only a part of all problems. **Not checked yet:** real screen readers, real phones and Windows
high contrast.

## What your page has to do

- Set `lang` on the page, and give the chat a heading or a label.
- Choose `topHeading` so that headings in answers fit below the headings of your page.
- Check your own components. They are drawn as they are.

## Something gets in your way?

Open an [accessibility issue](https://github.com/LalithaDornipati/blood-ai-ui/issues/new?template=accessibility.yml).
