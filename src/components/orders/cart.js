// A line in the customer's cart: an item, or one choice of it.
export const lineKey = (id, choice) => `${id}|${choice || ''}`
