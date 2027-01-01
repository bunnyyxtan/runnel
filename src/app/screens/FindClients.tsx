import { useState } from 'react';
import { Button } from '../../ui/Button.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { useService, useSnapshot } from '../service-context.ts';
import { useAction } from '../use-action.ts';

/** After restoring from the 12 words, wherever the clients would be listed. */
export function FindClients() {
  const service = useService();
  const { searchNeeded } = useSnapshot();
  const [leftOut, setLeftOut] = useState(0);
  const search = useAction(async () => setLeftOut(await service.findClients()));
  return (
    <>
      {searchNeeded && (
        <Notice title="Your clients have not been found yet" action={<Button kind="secondary" busy={search.busy && 'Looking for your clients'} onClick={() => void search.run()}>Look for my clients</Button>}>
          {search.error ?? 'This takes up to a minute after you restore an account.'}
        </Notice>
      )}
      {leftOut > 0 && (
        <Notice tone="warn" title="Some addresses were left out">
          {leftOut} of your addresses did not pass the safety check, so they are not used. If a client is missing from your list, give them a new address.
        </Notice>
      )}
    </>
  );
}
