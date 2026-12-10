// The request log prints every path. An unsubscribe link carries a secret token that unsubscribes
// that lead, so hide it before the line reaches the logs.
export const maskSecrets = (line: string) => line.replace(/(\/unsubscribe\/)[^\s/?#]+/g, '$1***');
