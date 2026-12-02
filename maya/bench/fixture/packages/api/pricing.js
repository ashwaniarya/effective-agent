function applyDiscount(price, percent) {
  return price - (price * percent) / 100;
}

function addTax(price, rate) {
  return price * (1 + rate);
}

function roundMoney(amount) {
  return Math.round(amount * 100) / 100;
}

module.exports = { applyDiscount, addTax, roundMoney };
