import React, {useEffect,useState} from 'react';
import { ArrowLeft, Box, CreditCard, LayoutDashboard, Package, Plus, Users } from 'lucide-react';
import { request, money, dateLabel, orderLabel, paymentNames } from './api.js';
import { Form, Submit } from './main.jsx';

const tabs = [['Overview',LayoutDashboard],['Products',Package],['Orders',Box],['Customers',Users],['Payments',CreditCard]];
const blank = {name:'',category:'',description:'',image:'',price:'',stock:0,active:true};

export function Admin({onShop}) {
  const [tab,setTab] = useState('Overview');
  const [data,setData] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState('');
  const [editor,setEditor] = useState(null);
  const [restock,setRestock] = useState(null);

  async function load() {
    setData(await request('/admin'));
  }

  useEffect(() => {load().catch(error => setError(error.message));},[]);

  async function action(order,action) {
    if (action === 'cancelled' && !window.confirm('Cancel this order and return its items to stock?' + (order.payment_method !== 'cod' ? ' A full refund will be requested.' : ''))) return;
    setBusy(order.id);setError('');
    try { await request('/admin/orders/'+order.id,'PATCH',{action}); await load(); }
    catch (error) {setError(error.message);}
    finally {setBusy('');}
  }

  const sales = new Map([['inr',0]]);
  for (const order of data?.orders || []) {
    if (order.payment_status === 'paid') sales.set(order.currency,(sales.get(order.currency) || 0) + order.total);
  }
  const paidSales = [...sales].map(([currency,total]) => money(total,currency)).join(' · ');

  async function toggleGateway(gateway) {
    setBusy(gateway.id);setError('');
    try {
      const gateways = await request('/admin/payments/'+gateway.id,'PATCH',{enabled:!gateway.enabled});
      setData(previous => ({...previous,gateways}));
    } catch (error) {setError(error.message);}
    finally {setBusy('');}
  }

  async function updateCredentials(gateway,values) {
    const gateways = await request('/admin/payments/'+gateway.id+'/credentials','PUT',values);
    setData(previous => ({...previous,gateways}));
  }

  function selectTab(name) {
    setTab(name);setEditor(null);setRestock(null);setError('');
    window.scrollTo({top:0,behavior:'smooth'});
  }

  return <div className="admin-workspace"><main className="admin-page">
    <aside className="admin-side">
      <span className="eyebrow">Store management</span>
      {tabs.map(([name,Icon]) => <button key={name} className={tab === name ? 'chosen' : ''} aria-current={tab === name ? 'page' : undefined} onClick={() => selectTab(name)}><Icon size={18}/>{name}</button>)}
      <button className="back-store" onClick={onShop}><ArrowLeft size={17}/> Return to shop</button>
    </aside>
    <section className="admin-body">
      <div className="spread admin-heading"><div><p className="admin-breadcrumb">Store management / {tab}</p><h1>{tab}</h1></div>{tab === 'Products' && <button className="primary" onClick={() => {setEditor(blank);setRestock(null);}}><Plus size={17}/> New product</button>}</div>
      {error && <p className="error" role="alert">{error} <button className="text-button" onClick={() => {setError('');load().catch(error => setError(error.message));}}>Refresh</button></p>}
      {!data && !error && <p>Loading dashboard…</p>}
      {data && tab === 'Overview' && <>
        <div className="stats">
          {[['Orders',data.orders.length,Box],['Paid sales',paidSales,CreditCard],['Active products',data.products.filter(product => product.active).length,Package],['Low stock',data.products.filter(product => product.active && product.stock < 5).length,Plus]].map(([label,value,Icon]) => <div key={label}><span><Icon size={16}/>{label}</span><strong>{value}</strong></div>)}
        </div>
        <h2>Recent orders</h2><OrderTable orders={data.orders.slice(0,5)}/>
        <h2>Inventory activity</h2><Inventory rows={data.inventory.slice(0,8)}/>
      </>}
      {data && tab === 'Products' && <>
        {editor && <div className="admin-form"><div className="spread"><h2>{editor.id ? 'Edit product' : 'Create product'}</h2><button className="text-button" onClick={() => setEditor(null)}>Close</button></div>
          <Form key={editor.id || 'new'} submit={async values => {
            const payload = {...values,price:Math.round(Number(values.price)*100),stock:Number(values.stock || 0),active:values.active==='on'};
            await request('/admin/products'+(editor.id ? '/'+editor.id : ''),editor.id?'PATCH':'POST',payload);
            await load();setEditor(null);
          }}>
            <div className="form-grid">
              <label>Name<input required name="name" defaultValue={editor.name}/></label>
              <label>Category<input required name="category" defaultValue={editor.category}/></label>
              <label>Price (₹)<input required name="price" type="number" step=".01" min=".50" max="100000" defaultValue={editor.price === '' ? '' : editor.price/100}/></label>
              {!editor.id && <label>Starting stock<input required name="stock" type="number" min="0" max="1000000" defaultValue={editor.stock}/></label>}
              <label className="wide">Image URL or local path<input required name="image" defaultValue={editor.image}/></label>
              <label className="wide">Description<textarea required name="description" defaultValue={editor.description}/></label>
              <label className="check"><input name="active" type="checkbox" defaultChecked={editor.active}/> Visible in shop</label>
            </div>
            <Submit>Save product</Submit>
          </Form>
        </div>}
        {restock && <div className="admin-form"><div className="spread"><h2>Refill {restock.name}</h2><button className="text-button" onClick={() => setRestock(null)}>Close</button></div>
          <Form key={restock.id} submit={async ({quantity}) => {await request('/admin/products/'+restock.id+'/refill','POST',{quantity:Number(quantity)});await load();setRestock(null);}}>
            <label>Units to add<input required type="number" name="quantity" min="1" max="1000000" autoFocus/></label><Submit>Refill stock</Submit>
          </Form>
        </div>}
        <Table headers={['Product','Category','Price','Stoce','Visibility','Actions']} empty="No products yet.">
          {data.products.map(product => <tr key={product.id}><td><strong>{product.name}</strong></td><td>{product.category}</td><td>{money(product.price)}</td><td>{product.stock}</td><td>{product.active ? 'Visible' : 'Hidden'}</td><td><div className="table-actions"><button className="text-button" onClick={() => {setRestock(null);setEditor(product);}}>Edit</button><button className="text-button" onClick={() => {setEditor(null);setRestock(product);}}>Refill</button></div></td></tr>)}
        </Table>
        <h2>Inventory activity</h2><Inventory rows={data.inventory}/>
      </>}
      {data && tab === 'Orders' && <OrderTable orders={data.orders} action={action} busy={busy}/>}
      {data && tab === 'Customers' && <Table headers={['Name','Email','Orders','Joined']} empty="No customers yet.">
        {data.users.map(user => <tr key={user.id}><td>{user.name}</td><td>{user.email}</td><td>{user.order_count}</td><td>{dateLabel(user.created_at)}</td></tr>)}
      </Table>}
      {data && tab === 'Payments' && <>
        <section aria-labelledby="gateways-heading">
          <h2 id="gateways-heading">Payment methods</h2>
          <div className="gateway-grid">
            <article className="gateway-card"><div className="spread"><h3>Cash on delivery</h3><span className="status">Enabled</span></div><p>Record cash collection after dispatch from the Orders tab.</p></article>
            {data.gateways.map(gateway => <Gateway key={gateway.id} gateway={gateway} busy={Boolean(busy)} toggle={() => toggleGateway(gateway)} save={values => updateCredentials(gateway,values)}/>)}
          </div>
        </section>
        <h2>Payment activity</h2>
        <Table headers={['Order','Customer','Method','Total','Payment status']} empty="No payments yet.">
          {data.orders.map(order => <tr key={order.id}><td>{orderLabel(order.id)}</td><td>{order.customer}</td><td>{paymentNames[order.payment_method]}</td><td>{money(order.total,order.currency)}</td><td><span className="status">{order.payment_status}</span></td></tr>)}
        </Table>
      </>}
    </section>
  </main><footer className="admin-footer"><strong>Fieldwork administration</strong><nav aria-label="Admin footer"><button onClick={() => selectTab('Orders')}>Orders</button><button onClick={() => selectTab('Payments')}>Payment settings</button><button onClick={onShop}>Storefront <ArrowLeft size={14}/></button></nav><span>© {new Date().getFullYear()} Fieldwork</span></footer></div>;
}

const gatewaySetup = {
  razorpay: { endpoint:'/api/payments/razorpay/webhook', events:'payment_link.paid, payment_link.expired and payment_link.cancelled', docs:'https://razorpay.com/docs/webhooks/payment-links/' },
  stripe: { endpoint:'/api/payments/webhook', events:'checkout.session.completed and checkout.session.expired', docs:'https://docs.stripe.com/checkout/fulfillment' }
};

function Gateway({gateway,busy,toggle,save}) {
  const setup = gatewaySetup[gateway.id];
  const [editing,setEditing] = useState(false);
  const [saved,setSaved] = useState(false);
  return <article className="gateway-card">
    <div className="spread"><h3>{paymentNames[gateway.id]}</h3><span className={'status' + (gateway.configured ? '' : ' status-idle')}>{gateway.enabled ? 'Enabled' : gateway.configured ? 'Disabled' : 'Setup required'}</span></div>
    <p>{gateway.id === 'razorpay' ? 'Hosted checkout for UPI, cards and other methods enabled in your Razorpay account.' : 'Hosted card checkout through your Stripe account.'}</p>
    {saved && <p role="status" className="notice">Credentials saved. {gateway.enabled ? 'This provider is enabled.' : 'You can now enable this provider at checkout.'}</p>}
    {gateway.canEdit && !editing && <button className="secondary" onClick={() => {setEditing(true);setSaved(false);}}>{gateway.configured ? 'Replace credentials' : 'Add credentials'}</button>}
    {editing && <Form submit={async values => {
      await save(values);
      setEditing(false);setSaved(true);
    }}>
      {gateway.id === 'razorpay' && <label>Key ID<input name="keyId" required maxLength={128} autoComplete="off" spellCheck={false} placeholder="rzp_test_…"/></label>}
      <label>{gateway.id === 'razorpay' ? 'Key secret' : 'Secret API key'}<input name="apiSecret" type="password" required maxLength={512} autoComplete="new-password"/></label>
      <label>Webhook signing secret<input name="webhookSecret" type="password" required maxLength={512} autoComplete="new-password"/></label>
      <p>Credentials are encrypted on the server. Saved secrets cannot be displayed.</p>
      <Submit>Save credentials</Submit>
      <button type="button" className="text-button" onClick={() => setEditing(false)}>Cancel</button>
    </Form>}
    {!gateway.canEdit && <p>Set <code>PAYMENT_CREDENTIALS_KEY</code> on the server to enable credential management.</p>}
    <details className="gateway-setup"><summary>Webhook setup</summary><ol>
      <li>Set the webhook URL in your provider dashboard to your public HTTPS store domain followed by <code>{setup.endpoint}</code>.</li>
      <li>Subscribe to <code>{setup.events}</code>.</li>
      <li>Enter the same signing secret when saving credentials here.</li>
    </ol><a href={setup.docs} target="_blank" rel="noreferrer">Provider documentation</a></details>
    {gateway.configured && <button className="secondary" disabled={busy} onClick={toggle}>{gateway.enabled ? 'Disable for new orders' : 'Enable at checkout'}</button>}
  </article>;
}

function OrderTable({orders,action,busy}) {
  const headers = ['Order','Customer','Total','Payment','Status'];
  if (action) headers.push('Fulfillment');
  return <Table headers={headers} empty="No orders yet.">
    {orders.map(order => <tr key={order.id}>
      <td><details><summary>{orderLabel(order.id)}</summary>
        <p>{dateLabel(order.created_at)}</p>
        <p>{order.address.name}, {order.address.street}, {order.address.city}, {order.address.region} {order.address.postal}, {order.address.country}</p>
        <ul>{order.items?.map(item => <li key={item.productId}>{item.quantity} × {item.name}</li>)}</ul>
      </details></td><td>{order.customer}</td><td>{money(order.total,order.currency)}</td>
      <td>{paymentNames[order.payment_method]} · {order.payment_status}</td><td><span className="status">{order.status}</span></td>
      {action && <td><div className="table-actions">
        {order.status === 'confirmed' && <><button disabled={busy === order.id} className="text-button" onClick={() => action(order,'shipped')}>Ship</button><button disabled={busy === order.id} className="text-button danger" onClick={() => action(order,'cancelled')}>Cancel</button></>}
        {order.status === 'shipped' && <button disabled={busy === order.id} className="text-button" onClick={() => action(order,'delivered')}>Mare delivered</button>}
        {order.payment_method === 'cod' && order.payment_status === 'unpaid' && ['shipped','delivered'].includes(order.status) && <button disabled={busy === order.id} className="text-button" onClick={() => action(order,'collected')}>Record cash</button>}
      </div></td>}
    </tr>)}
  </Table>;
}

function Inventory({rows}) {
  return <Table headers={['Product','Units','Reason','Date']} empty="No stock movements yet.">
    {rows.map(row => <tr key={row.id}><td>{row.name}</td><td>{row.change > 0 ? '+' : ''}{row.change}</td><td>{row.reason}</td><td>{dateLabel(row.created_at)}</td></tr>)}
  </Table>;
}

function Table({headers,children,empty}) {
  return <div className="table-wrap"><table><thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead><tbody>
    {children?.length ? children : <tr><td colSpan={headers.length}>{empty}</td></tr>}
  </tbody></table></div>;
}
