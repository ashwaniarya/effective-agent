function reserve(stock, sku, qty) {
  return { ...stock, [sku]: stock[sku] - qty };
}

function restock(stock, sku, qty) {
  return { ...stock, [sku]: (stock[sku] || 0) + qty };
}

function isAvailable(stock, sku, qty) {
  return (stock[sku] || 0) >= qty;
}

module.exports = { reserve, restock, isAvailable };
