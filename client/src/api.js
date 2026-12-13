export const money = (minorUnits, currency = 'inr') => new Intl.NumberFormat('en-IN', {
  style:'currency',currency:currency.toUpperCase(),currencyDisplay:currency === 'inr' ? 'symbol' : 'code',maximumFractionDigits:2
}).format(minorUnits / 100);
export const paymentNames = { cod:'Cash on delivery', razorpay:'Razorpay', stripe:'Stripe' };
export const dateLabel = stamp => new Date(stamp).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
export const orderLabel = id => '#' + id.slice(0,8).toUpperCase();

export async function request(path, method = 'GET', body) {
  const response = await fetch('/api' + path, {
    method,
    ...(body === undefined ? {} : {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  });
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

export function persistedBag() {
  try { return JSON.parse(localStorage.getItem('fieldwork-bag')) || {}; }
  catch { return {}; }
}
