function padRight(text, width) {
  return text + ' '.repeat(Math.max(0, width - text.length));
}

function formatRow(cells, width) {
  return cells.map((cell) => padRight(cell, width)).join('|');
}

function formatMoney(amount) {
  return '$' + amount.toFixed(2);
}

module.exports = { padRight, formatRow, formatMoney };
