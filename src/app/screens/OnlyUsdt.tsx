import { Icon } from '../../ui/Icon.tsx';
import styles from './Clients.module.css';

/** Stands wherever an address can be copied. */
export const OnlyUsdt = () => <p className={styles.care}><Icon name="warn" />Only USDT on BNB Chain (BEP20). Anything else may be lost.</p>;
