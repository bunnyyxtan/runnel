import { Button, LinkButton } from '../../ui/Button.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { amountsHidden, useFlag } from '../../ui/flag.ts';
import { formatAmount } from '../../core/money.ts';
import { useService, useSnapshot } from '../service-context.ts';
import { useAction } from '../use-action.ts';
import { FindClients } from './FindClients.tsx';

/** Everything that needs the owner's attention, the most serious first. */
export function HomeNotices() {
  const service = useService();
  const { wordsChecked, gatheringStopped, offline, clients, ready } = useSnapshot();
  const isHidden = useFlag(amountsHidden);
  const resume = useAction(() => service.resumeGathering());
  return (
    <>
      {!wordsChecked && (
        <Notice tone="warn" title="Write down your 12 words" action={<LinkButton href="#/account/words" kind="secondary">Write them down</LinkButton>}>
          They are the only way back to your money if this device is lost or this browser is cleared.
        </Notice>
      )}
      {clients.filter((client) => client.strayed > 0n).map((client) => (
        <Notice key={client.index} tone="danger" title={`${isHidden ? 'Money' : `${formatAmount(client.strayed)} USDT`} from ${client.name} did not reach your private balance`}>
          The payment network lists it as arrived, but on the public side of your account. It still belongs to you, but others may see it, and this app cannot move it. Do not use this address again: add {client.name} once more under a new name.
        </Notice>
      ))}
      {gatheringStopped && (
        <Notice tone="danger" title="Collecting from your clients is paused" action={<Button kind="secondary" busy={resume.busy && 'Starting'} onClick={() => void resume.run()}>Start collecting again</Button>}>
          {resume.error && <><strong>{resume.error}</strong> </>}
          One transfer between your own addresses did not show up in your private balance. It never left your account, but this app stopped moving more money until you have seen this. The balance above is safe to send.
        </Notice>
      )}
      <FindClients />
      {offline && <Notice tone="warn" title="No connection">{ready === null ? 'Your balance appears here as soon as you are back online.' : 'These figures are from the last check. They update by themselves when you are back online.'}</Notice>}
    </>
  );
}
