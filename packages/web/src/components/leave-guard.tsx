import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from './ui/alert-dialog';
import { Button } from './ui/button';

interface LeaveGuardProps {
  isChanged: boolean;
  /** Cancel was pressed while there are changes. */
  isAsking: boolean;
  text: string;
  onKeep: () => void;
  onDiscard: () => void;
}

/** Warns before the changes in a form are lost. Put one in each form. */
export function LeaveGuard({ isChanged, isAsking, text, onKeep, onDiscard }: LeaveGuardProps) {
  // Two more ways to lose changes: another address inside the app, and leaving or reloading the page.
  const blocker = useBlocker(isChanged);
  useEffect(() => {
    if (!isChanged) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [isChanged]);

  const keepEditing = () => {
    onKeep();
    blocker.reset?.();
  };
  const discard = () => {
    onDiscard();
    blocker.proceed?.();
  };
  return (
    <AlertDialog open={isAsking || blocker.state === 'blocked'} onOpenChange={(isOpen) => !isOpen && keepEditing()}>
      <AlertDialogContent>
        <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
        <AlertDialogDescription>{text}</AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="default">Keep editing</Button>
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button onClick={discard}>Discard changes</Button>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
