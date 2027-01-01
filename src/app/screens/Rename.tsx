import { useState } from 'react';
import { Button } from '../../ui/Button.tsx';
import { TextField } from '../../ui/Field.tsx';
import form from '../../ui/form.module.css';
import { useAction } from '../use-action.ts';
import styles from './Clients.module.css';

export const MAX_NAME = 40;

export function Rename({ old, onSave, onDone }: { old: string; onSave: (name: string) => Promise<void>; onDone: () => void }) {
  const [name, setName] = useState(old);
  const save = useAction(async () => { await onSave(name); onDone(); });
  return (
    <form className={`${form.panel} ${styles.rename}`} noValidate onSubmit={(event) => { event.preventDefault(); void save.run(); }}>
      <TextField name="name" label="New name" autoComplete="off" autoFocus maxLength={MAX_NAME} value={name} error={save.error} onChange={(event) => { setName(event.target.value); save.clear(); }} />
      <div className={styles.buttons}>
        <Button type="submit" busy={save.busy && 'Saving'}>Save name</Button>
        <Button kind="secondary" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}
