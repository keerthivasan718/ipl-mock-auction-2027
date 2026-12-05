// First bid starts at the player's base price.
export function getOpeningBid(basePriceLakh) {
  return Number(basePriceLakh);
}

// Calculate the next valid bid increment.
export function getBidIncrement(currentBidLakh) {
  if (currentBidLakh < 200) {
    return 10; // ₹10 lakh increment below ₹2 crore
  }

  if (currentBidLakh < 1000) {
    return 20; // ₹20 lakh increment from ₹2 crore to below ₹10 crore
  }

  return 25; // ₹25 lakh increment from ₹10 crore onwards
}

// Calculate the next bid amount.
export function getNextBid(currentBidLakh) {
  return currentBidLakh + getBidIncrement(currentBidLakh);
}

// Validate whether a bid is exactly the next allowed bid.
export function isValidNextBid(currentBidLakh, proposedBidLakh) {
  return proposedBidLakh === getNextBid(currentBidLakh);
}

// Convert lakh to crore for display.
export function formatBid(lakh) {
  return `₹${(lakh / 100).toFixed(2)} Cr`;
}

