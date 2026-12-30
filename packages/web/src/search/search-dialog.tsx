import type { ScreenId, SearchReply } from '@evdnt/server/types';
import { Command } from 'cmdk';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useSearch } from '@/lib/queries';

/** ⌘K or Ctrl+K, on every screen. */
export function useSearchShortcut(open: () => void) {
  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      // The browser uses these keys too.
      event.preventDefault();
      // A question such as “Leave without saving?” needs its answer first.
      if (!document.querySelector('[role=alertdialog]')) open();
    };
    addEventListener('keydown', listener);
    return () => removeEventListener('keydown', listener);
  });
}

interface Result {
  id: string;
  title: string;
  kind: string;
  to: string;
}

const SCREENS: { id: ScreenId; title: string; to: string }[] = [
  { id: 'timeline', title: 'Timeline', to: '/' },
  { id: 'projects', title: 'Projects', to: '/projects' },
  { id: 'interview', title: 'Interview prep', to: '/interview' },
  { id: 'bullets', title: 'Resume bullets', to: '/bullets' },
  { id: 'reports', title: 'Reports', to: '/reports' },
  { id: 'stats', title: 'Your year', to: '/year' },
];

/** Where each result leads. Without a search yet, all screens. */
function toResults(reply: SearchReply | undefined): Result[] {
  const screens = SCREENS.filter(({ id }) => !reply || reply.screens.some((screen) => screen.id === id));
  return [
    ...screens.map(({ id, title, to }) => ({ id, title, to, kind: 'Screen' })),
    ...(reply?.projects ?? []).map(({ id, name }) => ({
      id,
      title: name,
      kind: 'Project',
      to: `/projects?project=${id}`,
    })),
    ...(reply?.items ?? []).map(({ id, title, date, project }) => ({
      id,
      title,
      kind: project.name,
      to: `/?month=${date.slice(0, 7)}&item=${id}`,
    })),
    ...(reply?.reports ?? []).map(({ id, title, period, periodStart }) => ({
      id,
      title,
      kind: 'Report',
      to: `/reports?period=${period}&date=${periodStart}`,
    })),
  ];
}

export function SearchDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const hasPicked = useRef(false);
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex max-h-[76vh] animate-in-up flex-col p-2.5"
        onOpenAutoFocus={() => (hasPicked.current = false)}
        // Closed without a choice, the focus returns to where it was. After one, it goes to the result.
        onCloseAutoFocus={(event) => {
          if (!hasPicked.current) return;
          event.preventDefault();
          const content = document.getElementById('content');
          if (!content?.contains(document.activeElement)) content?.focus({ preventScroll: true });
        }}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <SearchBox
          onPick={() => {
            hasPicked.current = true;
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Only on the page while the dialog is open, so every search starts empty. */
function SearchBox({ onPick }: { onPick: () => void }) {
  const [text, setText] = useState('');
  const [selected, setSelected] = useState('');
  const navigate = useNavigate();
  const query = text.trim();
  const found = useSearch(query);

  const results = toResults(query ? found.data : undefined);
  // Until the answer for these letters is here, the list shows the one before it.
  const isOld = query !== '' && (found.isPending || found.isPlaceholderData);
  const shown = query && !found.data ? [] : results;
  // The first result is ready for Enter, unless the arrow keys chose another one.
  const active = shown.some((result) => result.id === selected) ? selected : (shown[0]?.id ?? '');

  const pick = ({ to }: Result) => {
    onPick();
    void navigate(to);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Enter must not open an old result that is about to change.
    if (event.key === 'Enter' && isOld) event.preventDefault();
  };

  return (
    <Command
      label="Search"
      shouldFilter={false}
      loop
      value={active}
      onValueChange={setSelected}
      onKeyDown={onKeyDown}
      className="flex min-h-0 flex-col outline-none"
    >
      <Command.Input
        value={text}
        onValueChange={(value) => {
          setText(value);
          setSelected('');
        }}
        maxLength={200}
        placeholder="Search work and screens"
        className="min-h-12 w-full shrink-0 rounded-[10px] border bg-background px-3 text-foreground placeholder:text-muted-foreground"
      />
      <Command.List className="mt-2 min-h-0 overflow-y-auto" hidden={shown.length === 0}>
        {shown.map((result) => (
          <Command.Item
            key={result.id}
            value={result.id}
            onSelect={() => pick(result)}
            className="flex min-h-11 cursor-pointer scroll-my-2 items-center gap-3 rounded-[10px] px-3 py-1.5 font-medium data-[selected=true]:bg-accent"
          >
            <span className="min-w-0 flex-1 truncate">{result.title}</span>
            <span className="max-w-2/5 shrink-0 truncate text-sm text-muted-foreground">{result.kind}</span>
          </Command.Item>
        ))}
      </Command.List>
      <p role="status" className={shown.length > 0 ? 'sr-only' : 'm-3 text-muted-foreground'}>
        {query && found.isError
          ? `Search does not work now. ${found.error.message}`
          : isOld
            ? 'Searching'
            : shown.length === 0
              ? 'Nothing matches. Try a project name or a shorter word.'
              : `${shown.length} results`}
      </p>
    </Command>
  );
}
