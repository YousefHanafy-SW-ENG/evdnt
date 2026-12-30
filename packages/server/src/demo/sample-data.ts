import {
  commits,
  dayWindow,
  days,
  loadPeriodWork,
  metaKeys,
  meta,
  projects,
  reports,
  sessions,
  workItems,
  type Database,
} from '@evdnt/core';

/**
 * An invented year of work. December has the same projects, days and totals as the screens in
 * docs/design. As in a real log after its first run, the older months come from commits. Nothing
 * here is real.
 */
const PROJECTS = [
  { key: 'e', name: 'evdnt', repoKey: 'github.com/you/evdnt', client: null },
  { key: 'b', name: 'bookshop', repoKey: 'github.com/client/bookshop', client: 'Client work' },
  { key: 'f', name: 'fleet-api', repoKey: 'github.com/client/fleet-api', client: 'Client work' },
];

interface SampleItem {
  date: string;
  project: string;
  type: string;
  tech: string[];
  title: string;
  problem: string;
  whatIDid: string;
  result: string;
  resumeBullet?: string;
  interviewQuestion?: string;
  interviewStory?: string;
  skills?: string[];
  star?: boolean;
  usedInInterview?: boolean;
  /** Commits made for it. */
  commits?: number;
  /** Written from the commits between this day and `date`. */
  firstDate?: string;
  fromCommits?: boolean;
}

/** The entries that can be read in the screens. */
const DETAILED: SampleItem[] = [
  {
    date: '2026-12-22',
    project: 'e',
    type: 'Feature',
    tech: ['TypeScript', 'Node.js'],
    title: 'Session capture for Claude Code',
    problem: 'Claude Code saves everything: tool output, file contents, logs. One busy day was far too much to send to an AI.',
    whatIDid: 'Kept only the prompts, replies, files touched and commands run. Trimming by length came first, but it cut off the end, where the fix usually is.',
    result: 'A full day fits in one AI call, and running it twice never creates duplicates.',
    resumeBullet: 'Built a session parser that turns raw AI coding transcripts into clean, searchable work history.',
    interviewQuestion: 'Tell me about a messy problem you simplified.',
    interviewStory: 'The raw session files were mostly noise, so summaries came out vague. I looked at real sessions, kept the prompts, replies and commits, and dropped the rest. A whole day now fits in one request, and the summaries read like something I would write myself.',
    skills: ['Problem solving', 'Architecture'],
    star: true,
    commits: 4,
  },
  {
    date: '2026-12-22',
    project: 'e',
    type: 'Feature',
    tech: ['TypeScript', 'Node.js'],
    title: 'Redaction for tokens and .env values',
    problem: 'Sessions can contain API keys, and those must never be saved.',
    whatIDid: 'Added patterns for keys, tokens and private values, and ran them before anything reaches the database.',
    result: 'Secrets are removed on the laptop, before storage.',
    resumeBullet: 'Added on-device secret redaction so private keys never reach storage.',
    skills: ['Security'],
    commits: 2,
  },
  {
    date: '2026-12-22',
    project: 'b',
    type: 'Bug fix',
    tech: ['TypeScript'],
    title: 'Cart total wrong after removing a coupon',
    problem: 'Removing a coupon left the discount in the total, which blocked the release.',
    whatIDid: 'Found that the total was saved instead of worked out, and moved it to one place.',
    result: 'The total is always right, and the release went out.',
    resumeBullet: 'Fixed a pricing bug that blocked a release by calculating totals in one place.',
    skills: ['Debugging'],
    commits: 1,
  },
  {
    date: '2026-12-21',
    project: 'e',
    type: 'Architecture',
    tech: ['SQLite', 'Drizzle'],
    title: 'Database schema and automatic migrations',
    problem: 'The log has to survive updates without losing any work.',
    whatIDid: 'Wrote one schema, and ran migrations when the app opens.',
    result: 'Users never touch SQL.',
    resumeBullet: 'Designed a local-first database that updates itself without losing any work.',
    skills: ['Architecture'],
    commits: 3,
  },
  {
    date: '2026-12-21',
    project: 'f',
    type: 'Performance',
    tech: ['PostgreSQL'],
    title: 'Slow driver search',
    problem: 'Search got slower as the fleet grew.',
    whatIDid: 'Checked the query plan, saw a full scan, and added the right index.',
    result: 'Search is usable again at full fleet size.',
    resumeBullet: 'Rebuilt driver search with the right indexes, making it usable at full fleet size.',
    skills: ['Performance'],
    commits: 2,
  },
  {
    date: '2026-12-20',
    project: 'f',
    type: 'Integration',
    tech: ['Node.js', 'Redis'],
    title: 'Live driver location over WebSocket',
    problem: 'Customers kept refreshing the map to see their driver move.',
    whatIDid: 'Chose one socket per trip instead of polling, and made it recover when the phone loses signal.',
    result: 'The driver moves on the map without a refresh.',
    resumeBullet: 'Delivered live driver tracking over WebSocket with automatic recovery when the phone loses signal.',
    interviewQuestion: 'Describe a system you designed from scratch.',
    interviewStory: 'Customers were refreshing the map to see their driver move. I chose one socket per trip instead of polling, and made it recover on its own when the phone loses signal.',
    skills: ['Architecture'],
    star: true,
    commits: 5,
  },
  {
    date: '2026-12-20',
    project: 'b',
    type: 'Feature',
    tech: ['Flutter', 'Dart'],
    title: 'Arabic layout for checkout',
    problem: 'Checkout was left to right, even in Arabic.',
    whatIDid: 'Mirrored the layout and fixed prices and phone numbers inside Arabic text.',
    result: 'Checkout reads correctly in both languages.',
    resumeBullet: 'Shipped a right-to-left Arabic checkout across iOS and Android.',
    skills: ['Localization'],
    commits: 3,
  },
  {
    date: '2026-12-20',
    project: 'e',
    type: 'Architecture',
    tech: ['npm', 'Node.js'],
    title: 'One npm package for everything',
    problem: 'People need a simple way to install evdnt.',
    whatIDid: 'Packed the CLI, server and dashboard in one package.',
    result: 'One command starts everything.',
    resumeBullet: 'Packaged a full-stack app as a single npm package.',
    skills: ['Packaging'],
    commits: 2,
  },
  {
    date: '2026-12-14',
    project: 'b',
    type: 'Bug fix',
    tech: ['Node.js', 'PostgreSQL'],
    title: 'Duplicate orders on double tap',
    problem: 'A few buyers were charged twice, and nobody could reproduce it.',
    whatIDid: 'Found that a slow network let the second tap through, and fixed it on the server.',
    result: 'Buyers can no longer be charged twice, on any app version.',
    resumeBullet: 'Fixed duplicate orders at the server, so no app version could charge a buyer twice.',
    interviewQuestion: 'What was the hardest bug you fixed recently?',
    interviewStory: 'A few buyers were charged twice and nobody could reproduce it. I found that a slow network let the second tap through, and fixed it on the server so no app version could cause it again.',
    skills: ['Debugging', 'Ownership'],
    star: true,
    commits: 3,
  },
  {
    date: '2026-12-08',
    project: 'b',
    type: 'Integration',
    tech: ['Node.js', 'PostgreSQL'],
    title: 'Payment webhook retries',
    problem: 'Orders stayed unpaid when the payment provider sent its message late.',
    whatIDid: 'Made the handler safe to run twice, and replayed the missed messages.',
    result: 'Every missed order was recovered before the client noticed.',
    resumeBullet: 'Made payment webhooks safe to retry and recovered every missed order.',
    interviewQuestion: 'Tell me about a time you owned something in production.',
    interviewStory: 'Orders stayed unpaid when the payment provider sent its message late. I made the handler safe to run twice, replayed the missed ones, and told the client before they noticed.',
    skills: ['Debugging', 'Ownership'],
    star: true,
    usedInInterview: true,
    commits: 4,
  },
  {
    date: '2026-12-03',
    project: 'f',
    type: 'Performance',
    tech: ['Flutter', 'Dart'],
    title: 'Faster trip list',
    problem: 'The trip list felt stuck on older phones.',
    whatIDid: 'Measured first, saw that it loaded every trip at once, and moved it to pages with the newest first.',
    result: 'The list opens right away, also on older phones.',
    resumeBullet: 'Made a trip list fast on older phones by loading it in pages.',
    interviewQuestion: 'How do you approach slow software?',
    interviewStory: 'The trip list felt stuck on older phones. I measured first, saw that it loaded every trip at once, and moved it to pages with the newest first.',
    skills: ['Performance', 'Problem solving'],
    star: true,
    commits: 2,
  },
];

const TYPES: Record<string, string> = {
  F: 'Feature',
  B: 'Bug fix',
  P: 'Performance',
  A: 'Architecture',
  I: 'Integration',
};
const TECH: Record<string, string> = {
  T: 'TypeScript',
  N: 'Node.js',
  P: 'PostgreSQL',
  F: 'Flutter',
  S: 'SQLite',
};

/** The other entries from sessions: day | project | type | tech | title | problem | what I did | result */
const SHORT = `
09-21|b|F|T|Books by age|Parents asked which books fit their child.|Added an age to children's books and a filter for it.|Parents find a book on their own.
09-21|f|B|NP|Two trips at the same time|A driver could be planned twice.|Checked for other trips before saving a new one.|Every driver has one trip at a time.
09-23|f|F|T|Copy a trip|Planners typed the same trip every week.|Added a button that copies a trip to another day.|Weekly trips take one click.
09-24|b|B|NP|Orders without an address|Some orders arrived without a street.|Checked the address before the payment starts.|Every order can be sent.
09-28|b|P|TN|Faster author pages|Pages of busy authors took long to open.|Loaded their books in pages.|Author pages open right away.
09-29|f|F|FS|Trips of tomorrow in the app|Drivers called to ask about the next day.|Showed the plan of the next day in the app.|Drivers see their plan the evening before.
10-04|b|A|NP|Order model for the new shop|Orders and payments were mixed in one table.|Split orders, payments and refunds into their own tables.|A refund no longer changes the order.
10-05|f|F|NP|Trip status history|Support could not see when a trip changed.|Saved every status change with its time.|Support answers questions about a trip in one look.
10-06|b|F|T|Book page with sample chapter|Readers wanted to look inside before buying.|Added a reader for the first chapter to the book page.|Readers can start a book without leaving the shop.
10-06|f|B|NP|Trips closed twice|Two drivers could close the same trip.|Locked the trip while it is being closed.|A trip ends once.
10-08|b|I|NP|Delivery company labels|Staff typed every address by hand.|Connected the delivery company and printed labels from the order.|Addresses are never typed twice.
10-11|f|F|F|Driver sign-in by code|Drivers forgot their passwords.|Built a sign-in with a one-time code.|Drivers no longer need a password.
10-12|b|B|T|Search ignored accents|Searching without accents found nothing.|Compared names without accents on both sides.|Readers find authors however they type them.
10-12|b|F|NP|Low stock warnings|Popular books ran out without notice.|Added a daily list of books that are almost gone.|The shop orders in time.
10-14|f|P|NP|Slow trip export|Exporting a month of trips timed out.|Streamed the rows instead of loading them all.|Exports finish, whatever their size.
10-15|b|F|F|Wish list in the app|Readers kept books in the cart to remember them.|Built a wish list that follows the account.|Carts show what people really buy.
10-18|f|A|FS|Trips without a connection|Drivers lost their trip in tunnels.|Stored the current trip on the phone and synced it later.|A trip survives a lost signal.
10-18|b|B|T|Wrong tax on gift cards|Gift cards were taxed twice.|Moved the tax to the moment a card is used.|Receipts are right.
10-19|f|A|TN|One place for permissions|Every route checked permissions in its own way.|Moved the rules to one module with tests.|A new route is safe by default.
10-20|b|F|T|Discounts by category|Every sale had to be set per book.|Added discounts that apply to a whole category.|A sale is ready in one step.
10-22|f|B|F|Map jumped to the wrong city|The map opened at an old position.|Waited for a fresh position before showing the map.|The map opens where the driver is.
10-25|b|P|NP|Faster home page|The home page asked the database for every shelf.|Loaded all shelves with one query.|The home page opens without a wait.
10-26|f|F|NP|Fuel costs per vehicle|Costs were kept in a spreadsheet.|Added fuel entries to each vehicle.|Costs are visible per vehicle.
10-26|b|I|F|Order tracking in the app|Buyers wrote to ask where their order was.|Showed each delivery step in the app.|Buyers see it themselves.
10-27|f|B|T|Report in the wrong time zone|Late trips showed up on the next day.|Used the time zone of the depot in every report.|Trips are on the right day.
10-28|b|I|TN|Newsletter sign-up|Addresses were copied by hand every week.|Connected the sign-up form to the newsletter tool.|New readers get the next newsletter.
10-29|f|F|NP|Photo of the delivery|Customers said that parcels never arrived.|Let drivers add a photo at the door.|Most questions end with the photo.
11-01|b|F|T|Reviews with a rating|Readers had no place for an opinion.|Added reviews that the shop can approve.|Book pages have real opinions.
11-01|f|A|NP|Queue for notifications|A slow message service blocked trips.|Moved notifications to a queue with retries.|Trips never wait for a message.
11-02|b|B|F|Keyboard covered the pay button|Small phones hid the pay button.|Made the page scroll with the keyboard.|Everyone can reach the button.
11-03|f|F|T|Vehicle calendar|Two people booked the same van.|Built a calendar that shows who has which van.|Bookings no longer clash.
11-05|b|P|T|Smaller images|Covers loaded slowly on phones.|Made covers in the size that each screen needs.|Shelves fill quickly.
11-05|f|B|NP|Missing kilometers|Some trips had no distance.|Worked out the distance from the saved route.|Every trip has a distance.
11-08|b|F|NP|Returns from the order page|Returns went through email.|Added a return form that prints the label.|Returns need no email.
11-09|f|F|FS|Driver day overview|Drivers did not know what came next.|Built a list of the stops of the day.|Drivers plan their own breaks.
11-10|b|B|T|Empty cart after sign-in|Signing in threw the cart away.|Joined the old cart with the one of the account.|Nothing gets lost.
11-10|f|F|T|Alerts for late trips|Nobody noticed a late trip in time.|Added an alert when a trip falls behind.|The office can call the customer first.
11-11|b|P|F|Offline library|Bought samples needed a connection.|Kept opened samples on the phone.|Readers read on the train.
11-12|f|I|NP|Toll costs from the provider|Toll costs were added weeks later.|Imported them every night.|A trip shows its full cost the next day.
11-15|b|A|T|Shared components for shop and admin|The same button existed five times.|Moved the shared parts to one package.|A change shows up everywhere.
11-15|f|B|F|Battery drain while waiting|The app asked for the position all the time.|Asked less often while the van stands still.|Phones last the whole shift.
11-15|b|F|T|Staff picks|The shop had no place for its own advice.|Added a shelf that staff fill themselves.|The home page changes every week.
11-16|f|P|NP|Faster vehicle page|The page loaded the whole history.|Loaded only the last trips, and the rest on request.|The page opens quickly.
11-18|b|B|NP|Stock below zero|Two buyers could get the last copy.|Reserved the copy while the buyer pays.|The last copy is sold once.
11-18|f|F|T|Search in all trips|Finding an old trip took many clicks.|Added one search for driver, place and date.|Support finds a trip while on the phone.
11-19|b|F|F|Pay with one tap|Buyers stopped at the card form.|Added the payment sheet of the phone.|Paying takes one tap.
11-22|f|F|FS|Vehicle check before departure|Checks were done on paper.|Built a checklist that works without a signal.|Problems reach the workshop the same day.
11-23|b|I|T|Book data from the publisher|Titles and prices were typed by hand.|Imported them from the feed of the publisher.|New books appear on time.
11-23|f|B|T|Wrong driver in the invoice|A changed trip kept its first driver.|Read the driver from the trip when the invoice is made.|Invoices name the right person.
11-24|b|P|F|Smooth scrolling in long lists|Long shelves stuttered.|Built only the rows that are on the screen.|Lists scroll smoothly.
11-25|f|F|T|Roles for the office|Everyone could change everything.|Added roles for planning, finance and support.|People see what they need.
11-26|b|F|T|Gift wrapping|Wrapping was asked for in the notes.|Made it a choice at checkout.|The team no longer misses it.
11-26|f|A|T|Tests against a real database|Mocks hid mistakes in queries.|Ran the tests on a fresh database each time.|Broken queries fail before the release.
11-29|b|B|F|Notifications opened the wrong order|Tapping a message opened the last order.|Sent the order number with the message.|The right order opens.
11-30|f|F|F|Dark map at night|The bright map was tiring at night.|Switched the map with the light outside.|Drivers can look at it at night.
12-01|e|A|TNS|First plan and project setup|The idea had no shape yet.|Set up one repo for the command, the server and the dashboard.|Every part builds with one command.
12-01|b|F|T|Holiday opening hours|Hours were wrong on public holidays.|Let the shop set special days.|Visitors no longer find a closed door.
12-02|f|B|T|Double alerts|One late trip gave many alerts.|Sent one alert per trip and reason.|People read alerts again.
12-03|e|F|TN|Commands and help text|Nobody would remember many commands.|Kept three commands and hid the rest.|The help fits on one screen.
12-03|b|B|F|Checkout froze on old phones|An animation blocked the page.|Removed it and kept the page simple.|Checkout works on old phones.
12-06|e|F|TN|Reading git commits|A summary without commits missed half the day.|Read the user's own commits for each day.|Commits and sessions are in one log.
12-06|b|F|T|Order notes for staff|Staff kept notes in a chat.|Added notes to the order itself.|Everyone sees the same notes.
12-07|e|B|TNS|Commits counted twice|A rebase made every commit appear again.|Compared the time and first line instead of the id.|A rebase changes nothing.
12-08|e|F|TN|Summaries by the user's own AI|Paying for an AI was not an option.|Called the AI tool that is already installed.|Summaries cost nothing extra.
12-08|f|F|FS|Notes on a stop|Drivers called the office about gate codes.|Added notes that stay with the address.|The next driver knows the code.
12-09|f|I|FS|Navigation from the stop list|Drivers copied addresses to another app.|Opened the navigation app with the address filled in.|Drivers start with one tap.
12-09|b|P|NP|Faster order search|Staff waited for every search.|Added an index for the fields they use.|Results appear while typing.
12-10|e|B|T|Broken replies from the AI|One bad reply lost the whole day.|Checked every reply and asked once more.|A bad reply never loses work.
12-13|e|F|TNS|Joining work of several days|One feature showed up as three entries.|Compared new work with earlier entries.|A feature is one entry with one story.
12-13|f|F|T|Weekly numbers for the office|The office made the same table every Monday.|Built a page with the numbers of the week.|Mondays start with the page open.
12-14|e|P|TNS|Skipping days that did not change|Every run asked the AI about old days.|Saved a mark of what each day was written from.|A second run finishes at once.
12-14|b|F|NP|Pick up in the shop|Buyers nearby paid for delivery.|Added pickup with a message when it is ready.|Buyers can choose.
12-15|e|F|TS|First run without setup|A setup would scare people away.|Found the session folders without asking.|People start with one key.
12-16|b|A|NP|Prices in one place|The app and the shop worked out prices apart.|Moved all prices to the server.|Both always show the same price.
12-16|f|P|NP|Lighter position updates|Every position was a separate write.|Saved positions in groups.|The database has room to grow.
12-17|e|F|TNS|Checks that explain the problem|Setup errors were hard to understand.|Built a check that says what is wrong and how to fix it.|People fix it themselves.
12-17|b|B|T|Coupons on sale books|A coupon also lowered sale prices.|Made the rule explicit and tested it.|Sale prices stay as set.
`;

/** The entries from commits: first day | last day | project | type | tech | title | what I did | commits */
const FROM_COMMITS = `
2025-12-27|2025-12-29|b|A|TN|Project setup for the book shop|Set up the shop, its server and the first tests in one repo.|4
2025-12-30|2025-12-30|b|F|T|First shelf page|Added a page that lists books with cover, title and price.|2
2026-01-04|2026-01-07|b|F|TP|Book catalog with authors|Added tables for books and authors, and pages for both.|6
2026-01-08|2026-01-08|b|B|T|Prices without cents|Showed every price with two decimals.|1
2026-01-11|2026-01-13|b|F|TN|Search by title and author|Added a search field and the query behind it.|4
2026-01-15|2026-01-15|b|P|P|Index for the catalog|Added an index for the order of the shelves.|1
2026-01-18|2026-01-21|b|F|T|Shopping cart|Added a cart that stays after a refresh.|5
2026-01-26|2026-01-28|b|F|TN|Accounts for readers|Added sign-up, sign-in and a page for the account.|7
2026-02-01|2026-02-04|b|I|TN|Card payments|Connected the payment provider and its test mode.|6
2026-02-05|2026-02-05|b|B|N|Emails sent twice|Sent the order email only after the payment is saved.|2
2026-02-09|2026-02-11|b|F|T|Admin page for books|Added forms to add, change and remove books.|5
2026-02-16|2026-02-16|b|B|T|Covers with the wrong size|Kept the shape of each cover on every shelf.|1
2026-02-22|2026-02-24|b|A|TN|Checks for every form|Moved the checks of all forms to one shared file.|3
2026-03-01|2026-03-03|f|A|NP|Project setup for the fleet service|Set up the server, the database and the first routes.|5
2026-03-02|2026-03-02|b|B|T|Menu hidden on small phones|Moved the menu into a button on small screens.|1
2026-03-05|2026-03-09|f|F|NP|Vehicles and drivers|Added tables and routes for vehicles and drivers.|7
2026-03-10|2026-03-11|b|F|T|Shelves by subject|Added subjects to books and a page for each of them.|3
2026-03-15|2026-03-17|f|F|NP|First version of trips|Added trips with a start, an end and a driver.|6
2026-03-18|2026-03-18|f|B|N|Dates saved in local time|Saved all dates in one time zone.|2
2026-03-23|2026-03-25|b|F|TN|Order history|Added a page with all orders of a reader.|3
2026-03-29|2026-03-30|f|F|N|Sign-in for the office|Added sign-in and sessions for the office.|4
2026-04-01|2026-04-02|f|F|T|List of vehicles|Added a table of vehicles with filters.|3
2026-04-06|2026-04-08|f|I|N|Map service|Connected a map service for addresses and distances.|5
2026-04-09|2026-04-09|b|B|T|Cart badge out of date|Updated the number on the cart after every change.|1
2026-04-14|2026-04-16|f|F|NP|Depots|Added depots and linked every vehicle to one.|4
2026-04-20|2026-04-20|b|P|T|Less code on the first page|Loaded the admin pages only when they are opened.|2
2026-04-26|2026-04-28|f|A|NP|Changes of the database in files|Moved every change of the database to numbered files.|3
2026-05-03|2026-05-06|f|F|F|First driver app|Added an app with sign-in and the trips of today.|8
2026-05-07|2026-05-07|f|B|F|App stuck after sign-in|Waited for the saved session before opening the first page.|2
2026-05-10|2026-05-12|b|F|TN|Pages for authors|Added a page for each author with all their books.|3
2026-05-13|2026-05-13|b|B|N|Broken links in emails|Used the full address of the shop in every email.|1
2026-05-17|2026-05-20|f|F|F|Start and end a trip|Added buttons that start and end a trip in the app.|6
2026-05-19|2026-05-19|b|F|T|Books that go together|Added a row of related books to the book page.|2
2026-05-25|2026-05-26|f|I|FN|Messages to the phone|Connected a message service to the driver app.|4
2026-05-31|2026-05-31|f|B|N|Trips without a vehicle|Refused a trip that names no vehicle.|1
2026-06-02|2026-06-04|b|F|TN|Shipping costs by country|Added a table of costs and used it at checkout.|4
2026-06-08|2026-06-08|f|P|NP|Fewer queries for the trip list|Loaded drivers and vehicles together with the trips.|2
2026-06-14|2026-06-16|f|F|T|Planning board|Added a board where trips are planned by day.|6
2026-06-22|2026-06-22|b|B|T|Wrong currency for guests|Read the currency from the shop instead of the browser.|1
2026-07-05|2026-07-06|b|A|TN|New version of the server framework|Moved the routes to the new version and fixed the types.|3
2026-07-13|2026-07-13|f|B|F|Crash without a photo|Showed initials for drivers without a photo.|1
2026-07-21|2026-07-23|f|F|NP|Workshop visits|Added visits to the workshop to each vehicle.|4
2026-08-02|2026-08-04|b|F|F|First version of the shop app|Added an app with shelves, search and the cart.|7
2026-08-05|2026-08-05|b|B|F|Images missing in the app|Allowed the image server in the settings of the app.|1
2026-08-10|2026-08-12|f|F|T|Print a day plan|Added a page for the printer with all trips of a day.|3
2026-08-16|2026-08-18|b|F|FN|Sign-in for the app|Used the accounts of the shop in the app.|5
2026-08-19|2026-08-19|f|B|P|Slow start after midnight|Moved the cleanup of old positions to small steps.|2
2026-08-25|2026-08-27|f|F|NP|Customers and contacts|Added customers with several contacts each.|5
2026-08-30|2026-08-31|b|P|TN|Shelves from a cache|Kept the shelves in a cache until a book changes.|3
2026-09-01|2026-09-03|b|F|T|New look for the shop|Changed the colors, the type and the space on every page.|6
2026-09-06|2026-09-08|f|F|T|Filters on the planning board|Added filters by depot, driver and vehicle.|4
2026-09-09|2026-09-09|b|B|T|Search field lost its text|Kept the words of a search in the address.|1
2026-09-14|2026-09-16|f|A|N|Logs that can be searched|Gave every request a number and wrote it to the logs.|3
`;

const SUMMARIES: Record<string, Record<string, string>> = {
  '2026-12-22': { e: 'evdnt reads real sessions, and the bookshop release is unblocked.', b: '' },
  '2026-12-21': { e: 'Database settled, driver search fast again.', f: '' },
  '2026-12-20': { f: 'Live tracking works end to end.', b: '', e: '' },
};

const LAST_RUN = new Date(2026, 11, 22, 18, 42);

const REPORT = {
  headline: 'A month of making things reliable: safer payments, live tracking, and a working evdnt.',
  highlights: [
    ['Session capture for Claude Code', 'evdnt can read a real day of work and turn it into a clean log.'],
    ['Live driver location over WebSocket', 'Customers now see the driver move without refreshing.'],
    ['Duplicate orders on double tap', 'Buyers can no longer be charged twice, on any app version.'],
  ],
  learned:
    'Making a handler safe to run twice came up again and again. I also used SQLite and Drizzle for the first time.',
  next: 'My best stories are all about code, and none is about leading people. If I review code or guide someone in January, I should write it down.',
};

function parseShort(): SampleItem[] {
  return SHORT.trim()
    .split('\n')
    .map((line, i) => {
      const [day, project, type, tech, title, problem, whatIDid, result] = line.split('|') as [
        string, string, string, string, string, string, string, string,
      ];
      return {
        date: `2026-${day}`,
        project,
        type: TYPES[type]!,
        tech: [...tech].map((letter) => TECH[letter]!),
        title,
        problem,
        whatIDid,
        result,
        commits: 1 + (i % 3),
      };
    });
}

function parseFromCommits(): SampleItem[] {
  return FROM_COMMITS.trim()
    .split('\n')
    .map((line) => {
      const [firstDate, date, project, type, tech, title, whatIDid, commitCount] = line.split('|') as [
        string, string, string, string, string, string, string, string,
      ];
      return {
        firstDate,
        date,
        project,
        type: TYPES[type]!,
        tech: [...tech].map((letter) => TECH[letter]!),
        title,
        // Commits do not say these.
        problem: '',
        result: '',
        whatIDid,
        commits: Number(commitCount),
        fromCommits: true,
      };
    });
}

/** The bookshop is written with Codex, the rest with Claude Code. */
const toolOf = (project: string) => (project === 'b' ? 'codex' : 'claude_code');

/** Fills an empty database. */
export async function addSampleData(db: Database): Promise<void> {
  const items = [...parseFromCommits(), ...parseShort(), ...DETAILED.toReversed()].sort((a, b) => a.date.localeCompare(b.date));
  await db.transaction(async (tx) => {
    const projectIds = new Map<string, string>();
    for (const [i, { key, ...project }] of PROJECTS.entries()) {
      // One after the other, because colors follow this order.
      const createdAt = new Date(2025, 11, 27, 9, i);
      const [row] = await tx.insert(projects).values({ ...project, createdAt }).returning();
      projectIds.set(key, row!.id);
    }

    const dayIds = new Map<string, string>();
    let count = 0;
    for (const { date, project, commits: commitCount = 1, ...item } of items) {
      const projectId = projectIds.get(project)!;
      const key = `${date} ${project}`;
      if (!dayIds.has(key)) {
        const summaryMd = item.fromCommits ? '' : (SUMMARIES[date]?.[project] ?? item.result);
        const [day] = await tx.insert(days).values({ date, projectId, summaryMd }).returning();
        dayIds.set(key, day!.id);
      }
      await tx.insert(workItems).values({
        resumeBullet: item.whatIDid,
        ...item,
        projectId,
        dayId: dayIds.get(key)!,
        tool: item.fromCommits ? null : toolOf(project),
        firstDate: item.firstDate ?? date,
        lastDate: date,
      });
      const morning = dayWindow(date).start.getTime() + 9 * 3600_000;
      for (let i = 0; i < commitCount; i++) {
        count++;
        await tx.insert(commits).values({
          projectId,
          sha: count.toString(16).padStart(40, '0'),
          committedAt: new Date(morning + count * 60_000),
          message: item.title,
          filesChanged: 1 + (count % 5),
          insertions: 10 + (count % 40),
          deletions: count % 15,
        });
      }
    }

    await tx.insert(meta).values({ key: metaKeys.lastRun('demo', 'demo'), value: LAST_RUN.toISOString() });

    // Codex is signed out, so three of its days wait, as in the menu of docs/design/v2.
    for (const tool of ['claude_code', 'codex'] as const) {
      await tx.insert(sessions).values({
        projectId: projectIds.get(tool === 'codex' ? 'b' : 'e')!,
        source: tool,
        externalId: `demo-${tool}`,
        account: 'personal',
        machine: 'demo',
        startedAt: LAST_RUN,
        endedAt: LAST_RUN,
        promptCount: 1,
        extractText: '{}',
      });
    }
    for (const date of ['2026-12-23', '2026-12-24', '2026-12-25']) {
      const reason = 'Codex CLI is not signed in. Run `codex login`, then run evdnt again.';
      await tx.insert(meta).values({ key: metaKeys.unfinished(date, projectIds.get('b')!, 'codex'), value: reason });
    }
  });

  const work = await loadPeriodWork(db, { period: 'month', start: '2026-12-01' });
  const highlights = REPORT.highlights.map(([title = '', text = '']) => {
    const { item } = work.items.find((entry) => entry.item.title === title)!;
    return { itemId: item.id, projectId: item.projectId, title, text };
  });
  await db.insert(reports).values({
    ...REPORT,
    highlights,
    period: 'month',
    periodStart: '2026-12-01',
    sourceHash: work.hash,
    createdAt: LAST_RUN,
  });
}
