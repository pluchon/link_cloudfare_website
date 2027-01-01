interface Connection {
  saveData?: boolean;
  effectiveType?: string;
}

/** 仅用于可选预取。没有网络信息时，仍需由实际交互触发。 */
export function canPrefetch(
  connection: Connection | undefined = (navigator as Navigator & { connection?: Connection })
    .connection,
) {
  return (
    !connection?.saveData && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '')
  );
}
