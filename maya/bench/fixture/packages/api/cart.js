function addItem(cart, item) {
  return [...cart, item];
}

function removeItem(cart, id) {
  return cart.filter((item) => item.id !== id);
}

function cartTotal(cart) {
  return cart.reduce((sum, item) => sum + item.price * item.qty, 0);
}

module.exports = { addItem, removeItem, cartTotal };
