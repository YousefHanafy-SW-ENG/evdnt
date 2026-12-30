import { Navigate, type RouteObject } from 'react-router';
import { BulletsPage } from '@/bullets/bullets-page';
import { Shell } from '@/components/shell';
import { InterviewPage } from '@/interview/interview-page';
import { ProjectsPage } from '@/projects/projects-page';
import { ReportsPage } from '@/reports/reports-page';
import { CrashPage, NotFoundPage } from '@/screens/other-pages';
import { StatsPage } from '@/stats/stats-page';
import { TimelinePage } from '@/timeline/timeline-page';

/** Which screen belongs to which address. `Shell` stays on the page around all of them. */
export const routes: RouteObject[] = [
  {
    element: <Shell />,
    errorElement: <CrashPage />,
    children: [
      { index: true, element: <TimelinePage /> },
      { path: 'projects', element: <ProjectsPage /> },
      { path: 'interview', element: <InterviewPage /> },
      { path: 'bullets', element: <BulletsPage /> },
      { path: 'reports', element: <ReportsPage /> },
      { path: 'year', element: <StatsPage /> },
      { path: 'stats', element: <Navigate to="/year" replace /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
