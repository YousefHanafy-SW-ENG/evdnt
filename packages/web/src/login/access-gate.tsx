import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useAccess } from '@/lib/access';
import { isOnThisComputer } from '@/lib/api';
import { useStatus } from '@/lib/queries';
import { CenteredPage } from './centered-page';
import { LoginPage } from './login-page';

/** Shows the log only when the server lets this browser in, and the login screen otherwise. */
export function AccessGate({ children }: { children: ReactNode }) {
  const access = useAccess();
  const { isPending } = useStatus();
  if (access.state === 'login') return <LoginPage />;
  if (access.state === 'old_version') {
    return (
      <CenteredPage title="This page needs an update" text={access.message}>
        <p className="mb-7">
          In Render, open the service and choose Manual Deploy, then Deploy latest commit. It takes a few minutes.
        </p>
        <Button variant="default" onClick={() => location.reload()} className="min-h-[50px] w-full text-base">
          Load again
        </Button>
      </CenteredPage>
    );
  }
  // Online, nothing until the first answer, so that the menu does not flash by before the login.
  return isPending && !isOnThisComputer ? null : children;
}
