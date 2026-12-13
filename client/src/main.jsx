import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDown, ArrowDownRight, ArrowRight, ArrowUpRight, Box, CreditCard, Leaf, Menu, Minus, Plus, Search, ShoppingBag, Truck, UserRound, X } from 'lucide-react';
import { request, money, dateLabel, orderLabel, persistedBag, paymentNames } from './api.js';
import { Admin } from './admin.jsx';
import './style.css';

const categories = ['All objects','Furniture','Decor','Lighting','Textiles'];
const addressFields = [['name','Full name','name'],['street','Street address','street-address'],['city','City','address-level2'],['region','State or region','address-level1'],['postal','Postal code','postal-code'],['country','Country','country-name']];

function Brand({ onClick }) {
  return <button className="brand" onClick={onClick} aria-label="Fieldwork home"><span className="brand-mark" aria-hidden="true">✳</span>fieldwork<span className="brand-dot">.</span></button>;
}

function App() {
  const [store,setStore] = useState({products:[],gateways:[],shippingFee:0,freeShippingAt:0});
  const [loading,setLoading] = useState(true);
  const [storeError,setStoreError] = useState('');
  const [user,setUser] = useState(null);
  const [bag,setBag] = useState(persistedBag);
  const [panel,setPanel] = useState('');
  const [selected,setSelected] = useState(null);
  const [category,setCategory] = useState('All objects');
  const [query,setQuery] = useState('');
  const [search,setSearch] = useState(false);
  const [menu,setMenu] = useState(false);
  const [admin,setAdmin] = useState(location.hash === '#admin');
  const [message,setMessage] = useState('');
  const [returnToCheckout,setReturnToCheckout] = useState(false);
  const [attempt,setAttempt] = useState(() => localStorage.getItem('fieldwork-attempt') || crypto.randomUUID());
  const [checkoutReturn] = useState(() => new URLSearchParams(location.search).get('checkout'));

  async function refreshStore() {
    setStoreError('');
    try { setStore(await request('/store')); }
    catch (error) { setStoreError(error.message); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    refreshStore();
    if (checkoutReturn) history.replaceState(null,'',location.pathname + '#orders');
    request('/auth/me').then(account => {
      setUser(account);
      if (location.hash === '#orders' && account) setPanel('orders');
      if (location.hash === '#orders' && !account) setPanel('auth');
      if (location.hash === '#admin' && account?.role !== 'admin') setPanel('auth');
    }).catch(error => setMessage(error.message));
  }, []);
  useEffect(() => { localStorage.setItem('fieldwork-bag',JSON.stringify(bag)); localStorage.setItem('fieldwork-attempt',attempt); },[bag,attempt]);
  useEffect(() => { if (message) { const timer = setTimeout(() => setMessage(''),3500); return () => clearTimeout(timer); } },[message]);

  const products = store.products.filter(product =>
    (category === 'All objects' || product.category === category) &&
    (product.name + ' ' + product.category + ' ' + product.description).toLowerCase().includes(query.toLowerCase())
  );
  const items = Object.entries(bag).flatMap(([id,quantity]) => {
    const product = store.products.find(item => item.id === id);
    return product ? [{product,quantity}] : [];
  });
  const count = items.reduce((sum,item) => sum + item.quantity,0);
  const subtotal = items.reduce((sum,{product,quantity}) => sum + product.price*quantity,0);
  const shipping = subtotal >= store.freeShippingAt || !subtotal ? 0 : store.shippingFee;

  function adjust(product,change) {
    const quantity = (bag[product.id] || 0) + change;
    if (change > 0 && quantity > Math.min(20,product.stock)) {
      setMessage('You’ve reached the available quantity.');
      return;
    }
    setBag(previous => {
      const next = {...previous};
      if (quantity <= 0) delete next[product.id];
      else next[product.id] = quantity;
      return next;
    });
    setAttempt(crypto.randomUUID());
    if (change > 0 && panel !== 'bag') setMessage('Added to your bag.');
  }

  function shop(choice = 'All objects') {
    setCategory(choice);
    setMenu(false);
    setAdmin(false);
    history.replaceState(null,'',location.pathname + '#shop');
    requestAnimationFrame(() => document.getElementById('shop')?.scrollIntoView({behavior:'smooth'}));
  }

  function account() {
    setMenu(false);
    setReturnToCheckout(false);
    setPanel(user ? 'account' : 'auth');
  }

  function showAdmin() {
    setPanel('');
    setAdmin(true);
    history.replaceState(null,'',location.pathname + '#admin');
    window.scrollTo(0,0);
  }

  function home() {
    setAdmin(false);
    setMenu(false);
    history.replaceState(null,'',location.pathname);
    window.scrollTo({top:0,behavior:'smooth'});
    if (admin) refreshStore();
  }

  async function finishOrder(address,method) {
    const result = await request('/orders','POST',{requestId:attempt,address,method,items:items.map(({product,quantity}) => ({id:product.id,quantity}))});
    localStorage.removeItem('fieldwork-bag');
    setBag({});
    setAttempt(crypto.randomUUID());
    if (result.url) { location.assign(result.url); return; }
    setMessage('Order ' + orderLabel(result.order.id) + ' received.');
    setPanel('orders');
    refreshStore();
  }

  const isAdmin = admin && user?.role === 'admin';
  const shippingMessage = store.freeShippingAt ? 'Free shipping from ' + money(store.freeShippingAt) : 'Delivery and payment';

  return <>
    {!isAdmin && <button className="announcement" onClick={() => setPanel('delivery')}>{shippingMessage} <ArrowUpRight size={12}/></button>}
    <header className={'navigation' + (isAdmin ? ' admin-nav' : '')}>
      <div className="nav-inner">
        <button className="icon menu-button" aria-label="Toggle menu" onClick={() => setMenu(!menu)}><Menu size={22}/></button>
        <Brand onClick={home}/>
        {isAdmin ? <span className="admin-top-label">Store administration</span> : <nav className={menu ? 'nav-links open' : 'nav-links'} aria-label="Main navigation">
          <button className={!admin ? 'nav-active' : ''} onClick={() => shop()}>Shop</button>
          {categories.slice(1).map(name => <button key={name} onClick={() => shop(name)}>{name}</button>)}
        </nav>}
        <div className="nav-actions">
          {isAdmin ? <button className="admin-store-link" onClick={home}>View storefront <ArrowUpRight size={15}/></button> : <button className="icon" aria-label="Search products" onClick={() => {shop();setSearch(true);}}><Search size={20}/></button>}
          <button className="icon" aria-label="Account" onClick={account}><UserRound size={20}/></button>
          {!isAdmin && <button className="icon bag-button" aria-label={'Shopping bag, ' + count + (count === 1 ? ' item' : ' items')} onClick={() => setPanel('bag')}><ShoppingBag size={20}/><span>{count}</span></button>}
        </div>
      </div>
    </header>
    {isAdmin ? <Admin onShop={home}/> : <main className="home">
      <section className="hero">
        <img className="hero-image" src="/hero.jpg" alt="Cognac leather lounge chair in a warmly lit living room"/>
        <div className="hero-copy">
          <span className="hero-kicker"><i/> THE FIELDWORK COLLECTION</span>
          <h1>Good things<br/>for <em>slow living.</em></h1>
          <p>Furniture and everyday objects that feel at home in the life you live.</p>
          <button className="primary hero-button" onClick={() => shop()}>Explore the collection <ArrowRight size={19}/></button>
        </div>
        <button className="hero-link" onClick={() => shop('Furniture')}>THE ALTON LOUNGE CHAIR <ArrowDownRight size={15}/></button>
      </section>
      <section className="service-strip" aria-label="Shopping services">
        <span><Truck size={19}/> {shippingMessage}</span>
        <span><Leaf size={19}/> Thoughtfully chosen materials</span>
        <span><CreditCard size={19}/> Secure checkout</span>
      </section>
      <section className="catalog" id="shop">
        <div className="section-heading">
          <div><span className="eyebrow"><i/> THE SHOP</span><h2>Find your everyday favorites.</h2></div>
          <span className="result-count">{products.length} {products.length === 1 ? 'object' : 'objects'}</span>
        </div>
        {search && <div className="search-field"><Search size={19}/><input autoFocus placeholder="Search the collection" aria-label="Search the collection" value={query} onChange={event=>setQuery(event.target.value)}/><button className="icon" aria-label="Close search" onClick={() => {setSearch(false);setQuery('');}}><X size={18}/></button></div>}
        <div className="filters" aria-label="Filter products">
          {[...new Set([...categories,...store.products.map(product => product.category)])].map(name => <button key={name} className={name === category ? 'chosen' : ''} aria-pressed={name === category} onClick={() => setCategory(name)}>{name}</button>)}
        </div>
        {loading && <p>Loading the collection…</p>}
        {storeError && <p className="error" role="alert">{storeError} <button className="text-button" onClick={refreshStore}>Try again</button></p>}
        {!loading && !storeError && !products.length && <p className="empty">No objects match your selection.</p>}
        <div className="product-grid">{products.map(product => <article key={product.id} className="product">
          <div className="product-media">
            <button className="image-button" onClick={() => {setSelected(product);setPanel('product');}} aria-label={'View ' + product.name}><img src={product.image} alt={product.name} loading="lazy"/></button>
            {product.stock ? <button className="quick-add" aria-label={'Add ' + product.name + ' to bag'} onClick={() => adjust(product,1)}><Plus size={21}/></button> : <span className="sold-out">Sold out</span>}
          </div>
          <p className="product-category">{product.category}</p>
          <div className="product-caption"><button onClick={() => {setSelected(product);setPanel('product');}}>{product.name}</button><span>{money(product.price)}</span></div>
        </article>)}</div>
      </section>
    </main>}
    {!isAdmin && <StoreFooter home={home} shop={shop} account={account} orders={() => { if (user) setPanel('orders'); else { history.replaceState(null,'',location.pathname + '#orders'); account(); } }} openDelivery={() => setPanel('delivery')} gateways={store.gateways}/> }
    {message && <div role="status" className="toast">{message}</div>}
    {panel && <Drawer key={panel} title={{auth:'Your account',bag:'Your bag',checkout:'Checkout',account:'Your account',orders:'Your orders',product:selected?.name,delivery:'Delivery and payment'}[panel]} close={() => setPanel('')}>
      {panel === 'auth' && <Auth onSuccess={account => {setUser(account);if (admin && account.role === 'admin') showAdmin();else setPanel(returnToCheckout ? 'checkout' : location.hash === '#orders' ? 'orders' : 'account');}}/>}
      {panel === 'account' && user && <div className="stack"><p>Signed in as <strong>{user.name}</strong></p><p className="muted">{user.email}</p><button className="primary" onClick={() => setPanel('orders')}>Order history <ArrowRight size={17}/></button>{user.role === 'admin' && <button className="secondary" onClick={showAdmin}>Admin panel <ArrowUpRight size={17}/></button>}<button className="text-button" onClick={async () => {try {await request('/auth/logout','POST');setUser(null);setPanel('');home();} catch(error){setMessage(error.message);}}}>Sign out</button></div>}
      {panel === 'product' && selected && <div className="stack"><img className="detail-img" src={selected.image} alt={selected.name}/><p className="product-category">{selected.category}</p><strong>{money(selected.price)}</strong><p>{selected.description}</p><button className="primary" disabled={!selected.stock} onClick={() => adjust(selected,1)}>{selected.stock ? 'Add to bag' : 'Sold out'} <Plus size={18}/></button><button className="secondary" onClick={() => setPanel('bag')}>View bag <ShoppingBag size={18}/></button></div>}
      {panel === 'bag' && <div className="stack">
        {!items.length ? <><p className="empty"><ShoppingBag size={24}/> Your bag is empty.</p><button className="primary" onClick={() => {setPanel('');shop();}}>Browse the shop <ArrowDown size={17}/></button></> : <>
          {items.map(({product,quantity}) => <div className="bag-row" key={product.id}><img src={product.image} alt=""/><div><strong>{product.name}</strong><p>{money(product.price)}</p><div className="quantity"><button className="icon" aria-label={'Decrease ' + product.name} onClick={() => adjust(product,-1)}><Minus size={14}/></button>{quantity}<button className="icon" aria-label={'Increase ' + product.name} onClick={() => adjust(product,1)}><Plus size={14}/></button></div></div></div>)}
          <Totals subtotal={subtotal} shipping={shipping}/>
          <button className="primary" onClick={() => {setReturnToCheckout(!user);setPanel(user ? 'checkout' : 'auth');}}>Continue to checkout <ArrowRight size={18}/></button>
        </>}
      </div>}
      {panel === 'checkout' && <Checkout user={user} gateways={store.gateways} subtotal={subtotal} shipping={shipping} onSubmit={finishOrder}/>}
      {panel === 'orders' && <Orders notice={checkoutReturn}/>}
      {panel === 'delivery' && <div className="stack delivery-info"><h3>Standard shipping</h3><p>Delivery fees are shown before you place an order.</p>{store.freeShippingAt > 0 && <p>Standard shipping costs {money(store.shippingFee)}. Orders of {money(store.freeShippingAt)} or more ship free.</p>}<h3>Payment options</h3><p>{['cod',...store.gateways].map(id => paymentNames[id]).join(', ')}.</p></div>}
    </Drawer>}
  </>;
}

function StoreFooter({home,shop,account,orders,openDelivery,gateways}) {
  return <footer className="store-footer">
    <div className="footer-inner">
      <div className="store-footer-grid">
        <div className="footer-brand"><Brand onClick={home}/><p>Furniture and everyday objects for a home that feels like yours.</p></div>
        <nav aria-label="Footer collections"><h2>Explore</h2>{categories.slice(1).map(category => <button key={category} onClick={() => shop(category)}>{category}</button>)}</nav>
        <nav aria-label="Footer customer links"><h2>Customer care</h2><button onClick={account}>My account</button><button onClick={orders}>Order history</button><button onClick={openDelivery}>Delivery and payment</button></nav>
        <div className="footer-payments"><h2>Payment methods</h2><ul>{['cod',...gateways].map(id => <li key={id}><CreditCard size={15}/>{paymentNames[id]}</li>)}</ul></div>
      </div>
      <div className="store-footer-bottom"><span>© {new Date().getFullYear()} Fieldwork</span><span>India · INR ₹</span><button onClick={() => window.scrollTo({top:0,behavior:'smooth'})}>Back to top ↑</button></div>
    </div>
  </footer>;
}

function Drawer({title,close,children}) {
  const ref = React.useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; dialog.close(); };
  },[]);
  return <dialog ref={ref} className="drawer" onCancel={event => {event.preventDefault();close();}} onClick={event => {if (event.target === event.currentTarget) close();}} aria-labelledby="drawer-title">
    <div className="drawer-content"><div className="drawer-header"><h2 id="drawer-title">{title}</h2><button className="icon" onClick={close} aria-label="Close panel"><X size={23}/></button></div>{children}</div>
  </dialog>;
}

function Auth({onSuccess}) {
  const [creating,setCreating] = useState(false);
  return <Form key={String(creating)} submit={data => request('/auth/' + (creating ? 'register' : 'login'),'POST',data).then(onSuccess)}>
    {creating && <label>Name<input name="name" required minLength={2} maxLength={100} autoComplete="name"/></label>}
    <label>Email<input name="email" type="email" required autoComplete="email"/></label>
    <label>Password<input name="password" type="password" required minLength={creating ? 10 : 1} maxLength={128} autoComplete={creating ? 'new-password' : 'current-password'}/></label>
    <Submit>{creating ? 'Create account' : 'Sign in'}</Submit>
    <button type="button" className="text-button" onClick={() => setCreating(!creating)}>{creating ? 'Already have an account? Sign in' : 'New to Fieldwork? Create an account'}</button>
  </Form>;
}

const FormState = React.createContext(false);
export function Form({submit,children,className=''}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  return <form className={'stack ' + className} onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);setError('');
    try {await submit(data);}
    catch (error) {setError(error.message);}
    finally {setBusy(false);}
  }}><FormState.Provider value={busy}>{children}{error && <p role="alert" className="error">{error}</p>}</FormState.Provider></form>;
}

export function Submit({children}) {
  const busy = React.useContext(FormState);
  return <button type="submit" className="primary" disabled={busy}>{busy ? 'Please wait…' : children} <ArrowRight size={17}/></button>;
}

function Totals({subtotal,shipping}) {
  return <dl className="totals"><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Shipping</dt><dd>{shipping ? money(shipping) : 'Free'}</dd></div><div><dt>Total</dt><dd>{money(subtotal+shipping)}</dd></div></dl>;
}

function Checkout({user,gateways,subtotal,shipping,onSubmit}) {
  return <Form submit={({method,...address}) => onSubmit(address,method)}>
    <h3>Delivery address</h3>
    {addressFields.map(([name,label,autocomplete]) => <label key={name}>{label}<input name={name} required minLength={2} maxLength={120} autoComplete={autocomplete} defaultValue={name === 'name' ? user?.name : undefined}/></label>)}
    <label>Payment method<select name="method"><option value="cod">Cash on delivery</option>{gateways.map(id => <option key={id} value={id}>Pay online with {paymentNames[id]}</option>)}</select></label>
    <Totals subtotal={subtotal} shipping={shipping}/>
    <Submit>Place order</Submit>
  </Form>;
}

function Orders({notice}) {
  const [orders,setOrders] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function load() {
    try {setOrders(await request('/orders'));setError('');}
    catch (error) {setError(error.message);}
  }
  useEffect(() => {load();},[]);
  return <div className="stack">
    {notice === 'success' && <p role="status" className="notice">Payment confirmation can take a moment. Refresh to check the latest status.</p>}
    {notice === 'cancel' && <p className="notice">You can resume payment while the checkout is open.</p>}
    <button className="secondary" onClick={load}>Refresh orders</button>
    {error && <p className="error" role="alert">{error}</p>}
    {!orders && !error && <p>Loading orders…</p>}
    {orders?.length === 0 && <p className="empty"><Box size={21}/> You haven’t placed any orders yet.</p>}
    {orders?.map(order => <article className="order-card stack" key={order.id}>
      <div className="spread"><strong>{orderLabel(order.id)}</strong><span className="status">{order.status}</span></div>
      <p className="muted">{dateLabel(order.created_at)} · {paymentNames[order.payment_method]} · {order.payment_status}</p>
      <ul>{order.items?.map(item => <li key={item.productId}>{item.quantity} × {item.name}</li>)}</ul><strong>{money(order.total,order.currency)}</strong>
      {order.status === 'pending' && <button className="primary" disabled={busy} onClick={async () => {setBusy(true);try {const {url}=await request('/orders/'+order.id+'/resume','POST',{});location.assign(url);} catch(error){setError(error.message);setBusy(false);}}}>Resume payment <ArrowRight size={17}/></button>}
    </article>)}
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
