import type { Project, ProjectPatch } from '@evdnt/server/types';
import { useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Field, INPUT } from '@/components/field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useEditProject } from '@/lib/queries';

interface ProjectFormProps {
  project: Project;
  isOpen: boolean;
  onClose: () => void;
}

export function ProjectForm({ project, isOpen, onClose }: ProjectFormProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-105 p-6">
        <DialogTitle className="mb-4 text-lg font-semibold">Edit project</DialogTitle>
        <Fields project={project} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

/** Apart from the dialog, so that its state starts fresh each time the dialog opens. */
function Fields({ project, onClose }: { project: Project; onClose: () => void }) {
  const [name, setName] = useState(project.name);
  const [client, setClient] = useState(project.client ?? '');
  const edit = useEditProject();
  const id = useId();
  const isNameEmpty = name.trim() === '';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isNameEmpty || edit.isPending) return;
    const patch: ProjectPatch = {};
    if (name.trim() !== project.name) patch.name = name.trim();
    if (client.trim() !== (project.client ?? '')) patch.client = client.trim() || null;
    if (Object.keys(patch).length === 0) return onClose();
    edit.mutate(
      { id: project.id, patch },
      {
        onSuccess: (saved) => {
          const isRedacted =
            (patch.name !== undefined && saved.name !== patch.name) ||
            (patch.client !== undefined && saved.client !== patch.client);
          toast.success(isRedacted ? 'Saved, without the private details in it' : 'Saved');
          onClose();
        },
        onError: (error) => toast.error(`Not saved. ${error.message}`),
      },
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-[18px]">
      <Field label="Name" htmlFor={`${id}name`}>
        <input
          id={`${id}name`}
          maxLength={200}
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={isNameEmpty}
          aria-describedby={isNameEmpty ? `${id}error` : undefined}
          className={INPUT}
        />
        {isNameEmpty && (
          <p id={`${id}error`} className="mt-1 text-sm text-destructive">
            A project needs a name.
          </p>
        )}
      </Field>
      <Field label="Client" htmlFor={`${id}client`}>
        <input
          id={`${id}client`}
          maxLength={200}
          value={client}
          onChange={(event) => setClient(event.target.value)}
          aria-describedby={`${id}hint`}
          className={INPUT}
        />
        <p id={`${id}hint`} className="mt-1 text-sm text-muted-foreground">
          Leave it empty for a personal project.
        </p>
      </Field>
      <div className="flex gap-2 phone:*:flex-1">
        <Button type="submit" variant="default" disabled={isNameEmpty || edit.isPending}>
          {edit.isPending ? 'Saving' : 'Save'}
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
