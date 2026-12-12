export function formatWatchProgress({
  durationSeconds = 0,
  maxAllowedSeconds = 0,
  watchLog = null,
}) {
  const duration = Math.max(0, Number(durationSeconds) || 0);
  const maxAllowed = Math.max(0, Number(maxAllowedSeconds) || 0);
  const totalWatchedSeconds = watchLog?.totalWatchedSeconds || 0;
  const rawPos = watchLog?.lastPositionSeconds || 0;
  const lastPositionSeconds =
    duration > 0 && rawPos >= duration ? 0 : Math.max(0, rawPos);
  const completedWatches = watchLog?.completedWatches || 0;
  const remainingSeconds =
    maxAllowed > 0 ? Math.max(0, maxAllowed - totalWatchedSeconds) : 0;
  const currentVideoRemainingSeconds =
    duration > 0 ? Math.max(0, duration - lastPositionSeconds) : 0;

  return {
    totalWatchedSeconds,
    maxAllowedSeconds: maxAllowed,
    remainingSeconds,
    lastPositionSeconds,
    currentVideoRemainingSeconds,
    completedWatches,
    videoDurationSeconds: duration,
    watchLimitReached: maxAllowed > 0 && totalWatchedSeconds >= maxAllowed,
  };
}