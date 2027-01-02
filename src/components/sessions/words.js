// The button that sends what is left: see getSessionDeliveries.
export const sendLabel = d => (d.due.length === d.ready.length ? 'Write the email' : d.due.length === 1 ? 'Send to the last one' : `Send to the other ${d.due.length}`)
