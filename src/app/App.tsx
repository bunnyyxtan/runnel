import { useState } from 'react';
import type { Service } from '../core/service.ts';
import { useRoute } from './route.ts';
import { AccountPage, PasswordPage, RemovePage, WordsPage } from './screens/Account.tsx';
import { ActivityPage } from './screens/ActivityPage.tsx';
import { ClientPage, NewClient } from './screens/Clients.tsx';
import { ClientsPage } from './screens/ClientsPage.tsx';
import { Frame } from './screens/Frame.tsx';
import { Home } from './screens/Home.tsx';
import { Payment } from './screens/Payment.tsx';
import { Send } from './screens/Send.tsx';
import { Unlock, Welcome } from './screens/Start.tsx';
import { SaveWallet, WalletPage, WalletsPage } from './screens/Wallets.tsx';
import { Words } from './screens/Words.tsx';
import { ServiceContext, useService, useSnapshot } from './service-context.ts';
import { Shell } from './Shell.tsx';

function OpenAccount() {
  const [place = '', detail] = useRoute();
  if (place === 'send') return <Send key={detail} id={detail} />;
  if (place === 'wallets') return !detail ? <WalletsPage /> : detail === 'new' ? <SaveWallet /> : <WalletPage key={detail} id={detail} />;
  if (place === 'activity') return detail ? <Payment id={detail} /> : <ActivityPage />;
  if (place === 'clients') return !detail ? <ClientsPage /> : detail === 'new' ? <NewClient /> : <ClientPage key={detail} index={Number(detail)} />;
  if (place === 'account') {
    if (detail === 'words') return <WordsPage />;
    if (detail === 'password') return <PasswordPage />;
    return detail === 'remove' ? <RemovePage /> : <AccountPage />;
  }
  return <Home />;
}

function Screens() {
  const service = useService();
  const { phase } = useSnapshot();
  const [newWords, setNewWords] = useState<string | null>(null);

  // A locked app keeps no words. After unlocking, the first page reminds the owner to write them down.
  if (newWords && phase === 'locked') setNewWords(null);

  if (phase === 'starting') return null;
  if (phase === 'locked') return <Unlock />;
  if (phase === 'new') return <Welcome onWords={setNewWords} />;
  if (newWords) {
    return (
      <Frame title="Write down your 12 words">
        <Words words={newWords} onDone={async () => { await service.wordsWereChecked(); setNewWords(null); }} />
      </Frame>
    );
  }
  return <Shell><OpenAccount /></Shell>;
}

export const App = ({ service }: { service: Service }) => <ServiceContext value={service}><Screens /></ServiceContext>;
