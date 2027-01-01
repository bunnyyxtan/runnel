import { createRoot } from 'react-dom/client';
import '../app/app.css';
import { App } from '../app/App.tsx';
import { DemoContext } from '../app/demo-context.ts';
import { keepFresh } from '../app/keep-fresh.ts';
import { ServiceContext } from '../app/service-context.ts';
import { DemoBar } from './DemoBar.tsx';
import { createDemoWorld, DEMO_PASSWORD, DEMO_WALLET } from './world.ts';

const root = createRoot(document.getElementById('root')!);
const world = await createDemoWorld();
keepFresh(world.service);
root.render(
  <DemoContext value={{ password: DEMO_PASSWORD, wallet: DEMO_WALLET }}>
    <ServiceContext value={world.service}><DemoBar world={world} /></ServiceContext>
    <App service={world.service} />
  </DemoContext>,
);
