/**
 * Launch before payments (5 Dec): the shop is live with real makers and pieces,
 * but orders are paused until Razorpay is switched on. Anything that would add
 * to the bag shows this note instead (store.addToBag sends 'baksa:orders-paused').
 * Switch: Admin → Sales & payments → "Take orders" (stock reservations).
 */
export const PAUSED_TEXT = 'Orders open very soon. Tap ♥ to save pieces to your wishlist till then.';
let box: HTMLDivElement | null = null; let timer = 0;
export function showOrdersPaused(text = PAUSED_TEXT) {
  if (typeof document === 'undefined') return;
  if (!box) {
    box = document.createElement('div'); box.setAttribute('role', 'status'); box.setAttribute('data-testid', 'toast-orders-paused');
    box.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:90;max-width:min(92vw,460px);padding:14px 20px;background:#3A1824;color:#FAF6EF;font:400 14.5px/1.5 Jost,system-ui,sans-serif;border-radius:12px;box-shadow:0 12px 30px rgba(0,0,0,.2);text-align:center;transition:opacity .3s';
    document.body.appendChild(box);
  }
  box.textContent = text; box.style.opacity = '1'; box.style.display = 'block';
  window.clearTimeout(timer); timer = window.setTimeout(() => { if (box) { box.style.opacity = '0'; window.setTimeout(() => { if (box) box.style.display = 'none'; }, 300); } }, 4200);
}
if (typeof window !== 'undefined') window.addEventListener('baksa:orders-paused', () => showOrdersPaused());
