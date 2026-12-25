import type { RouteObject } from 'react-router';
import { Shell } from '@/components/shell';
import { CrashPage, NotBuiltPage, NotFoundPage } from '@/screens/other-pages';
import { TimelinePage } from '@/timeline/timeline-page';

/** Which screen belongs to which address. `Shell` stays on the page around all of them. */
export const routes: RouteObject[] = [
  {
    element: <Shell />,
    errorElement: <CrashPage />,
    children: [
      { index: true, element: <TimelinePage /> },
      { path: 'projects', element: <NotBuiltPage title="Projects" /> },
      { path: 'interview', element: <NotBuiltPage title="Interview prep" /> },
      { path: 'bullets', element: <NotBuiltPage title="Resume bullets" /> },
      { path: 'reports', element: <NotBuiltPage title="Reports" /> },
      { path: 'stats', element: <NotBuiltPage title="Stats" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
