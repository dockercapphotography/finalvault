export const count = (n, word = 'photo') => `${n} ${word}${n === 1 ? '' : 's'}`
export const personName = p => p.name || p.email || 'No name'
