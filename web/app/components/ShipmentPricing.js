export const money = paise => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2
}).format(paise / 100);

export function ShipmentPricing({ shipment }) {
  return <>
    <div className="review-line"><span>Supplier subtotal</span><span>{money(shipment.subtotalPaise)}</span></div>
    {shipment.deliveryPaise != null && <>
      <div className="review-line"><span>Delivery fee</span><span>{money(shipment.deliveryPaise)}</span></div>
      <div className="review-line"><strong>Shipment total</strong><strong>{money(shipment.totalPaise)}</strong></div>
    </>}
  </>;
}

export function OrderPricing({ order }) {
  const shipments = (order.splits || order.groups).length;
  return <div className="order-pricing">
    <div className="review-line"><span>Products subtotal</span><span>{money(order.subtotalPaise)}</span></div>
    {order.deliveryPaise == null
      ? <small>Delivery fee was not recorded for this order.</small>
      : <>
        <div className="review-line">
          <span>Delivery ({shipments === 1 ? '1 shipment' : shipments + ' shipments'})</span>
          <span>{money(order.deliveryPaise)}</span>
        </div>
        <div className="review-line"><strong>Order total before tax</strong><strong>{money(order.totalPaise)}</strong></div>
      </>}
  </div>;
}
