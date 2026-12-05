import { useLocation } from 'wouter';
import PaapiBear from './PaapiBear';

/** Shows Paapi Bear on the About page only. Leaving the page unmounts him, which stops all his timers. */
export default function PaapiBearRoute() {
  const [location] = useLocation();
  return location === '/about' ? <PaapiBear /> : null;
}
