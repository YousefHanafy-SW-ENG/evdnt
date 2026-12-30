# Design, version 2

The new look for the evdnt dashboard, in dark and light, for desktop. It replaces the screens one folder up.

- `screens/`: a picture of every screen at 1360 px wide, at double size. Match these.
- `preview/`: the same screens as pages that work in a browser. Open `preview/opening.html` or `preview/timeline.html`. Add `?light` to an address for light mode. `runtime.js` only draws these previews, so never copy it into the app.
- `source/`: the code of each screen, made in a design tool. Use it for exact colors, spacing, sizes and text. Do not copy its structure: rebuild it with the React, Tailwind and shadcn/ui parts the app already has.

| Screen | Source | Pictures |
| --- | --- | --- |
| Timeline | `Main.dc.html` | `desktop-*-timeline.png`, `desktop-dark-timeline-*.png` |
| Projects | `Projects.dc.html` | `desktop-*-projects.png` |
| Your year (was Stats) | `Year.dc.html` | `desktop-*-year.png` |
| Interview prep | `Interview.dc.html` | `desktop-*-interview.png`, `desktop-dark-interview-story.png` |
| Resume bullets | `Bullets.dc.html` | `desktop-*-bullets.png` |
| Reports | `Reports.dc.html` | `desktop-*-reports.png` |
| Opening animation | `Intro.dc.html` | `opening-1` to `opening-4` |

## The look

- The menu sits on a darker ground (`--g`). The work sits on one sheet (`--bg`) with 8 px around it and a 14 px radius. There are no cards inside the sheet and few lines.
- One block is one piece of work, colored by its project. The same block is used in the month strip, Your year, Reports, the interview timer and the opening.
- All colors are CSS variables on `.ev` (dark) and `.ev.light`. The app needs more project colors than these: keep its six, and add a gray for "Other".
- The logos are the ones the app already has. Never redraw or recolor them.

## What each screen does

- **Timeline:** four parts, from top to bottom.
  - **Project bar:** All work, then the projects of this month with the most entries first, then "Other". Each shows its count and the change from last month. The highlight slides to the picked project and takes its color. Show five; more go in a "More" menu. The keys 1 to 5 pick them, unless someone is typing. The pick stays in the address.
  - **The month:** one block per entry, stacked by day, with a star on star stories. Picking a project makes the other blocks fall away and the rest settle. Picking a day shows only that day. On months with more than five entries in a day, all blocks get lower so they fit.
  - **Numbers:** count, work days in a row, change from last month, star stories, tech used for the first time, busiest day, and entries by type. All come from the log, never from the AI. A free weekend does not end a row of work days. Leave out a line when there is nothing to say.
  - **List and entry:** three days first, then a button for earlier days. The resume bullet comes first in an entry, with its Copy button. The project can be changed in the entry.
  - **Motion:** blocks drop in once when the month opens. A swap takes about half a second. "Replay month" builds the month day by day in about three seconds. Animate only transform and opacity. With reduced motion nothing moves and Replay is hidden.
  - The tool filter only shows with two tools or more. Months written from commits have no exact days: show those entries in one group, not on days.
- **Menu, bottom left:** one line per tool. It says when a tool is signed out, how many sessions wait and which command fixes it. Show only tools that evdnt found.
- **Projects:** one table, with a bar per month on one shared scale. The switch keeps its question before turning a project off.
- **Your year:** one block per entry, per month. "Copy as image" copies this page as a picture. Leave the button out until it works.
- **Interview prep:** a one-minute timer made of 20 blocks. The story stays hidden until it is asked for, or until the minute is stopped.
- **Resume bullets:** search in the bullet text and tech. The role, company and dates are text fields.
- **Reports:** earlier periods in a list beside the report.
- **Opening:** about 2.3 seconds, dark and light. It plays at most once a day in a browser, a click or a key skips it, it never delays loading, and it does not play with reduced motion.

## Not designed yet

- **Phones** (820 px and narrower): keep today's phone layout and rules, with the new colors.
- Empty, loading and error states: keep the ones the app has, in the new look.

All names, projects and numbers are sample data. The app shows real data from the API. Everything the app can do today has to stay possible, also when a picture does not show it, such as hiding an entry, editing, marking a story as used, regenerating a report and searching with Cmd+K.
