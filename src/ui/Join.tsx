import styles from './join.module.css';

const CLIENTS = [['Okafor & Sons', '0x5ceC', '13d3', '450.00'], ['Studio Nord', '0x643E', '9014', '2,310.00'], ['Ana Duarte', '0x218e', 'd9fE', '1,200.00']] as const;

/** The same picture as on the first page. Decoration here, so screen readers skip it. It also stands beside the lock screen, where nobody may take its figure for their own. `wet`: its lower half stands in water. */
export const Join = ({ wet = false }: { wet?: boolean }) => (
  <figure className={`${styles.join} ${wet ? styles.wet : ''}`} aria-hidden="true">
    <ul>{CLIENTS.map(([name, start, end, amount]) => <li key={name}><strong>{name}</strong><span>{start}<br />…&nbsp;{end}</span><b>{amount}</b></li>)}</ul>
    <p><span>Example balance</span><b>3,960.00 <small>USDT</small></b></p>
  </figure>
);
