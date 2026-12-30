export function verifySyncResult({
  syncStart,
  previousFetchedAt,
  syncedResult,
  postSyncSet,
}) {
  if (!syncedResult) {
    return {
      pass: false,
      status: 'unverified',
      note: 'No actual sync executed; preview only completed. QA assertion: never pass without actual sync.',
    }
  }

  if (syncedResult.status !== 'ready') {
    return {
      pass: false,
      status: syncedResult.status || 'failed',
      note: `Sync did not settle as ready (status: ${syncedResult.status}).`,
    }
  }

  const cards = syncedResult.data?.cards
  if (!Array.isArray(cards) || cards.length === 0) {
    return {
      pass: false,
      status: 'empty_cards',
      note: 'Sync settled as ready but cards list is missing or empty.',
    }
  }

  if (!postSyncSet || !Array.isArray(postSyncSet.cards) || postSyncSet.cards.length === 0) {
    return {
      pass: false,
      status: 'missing_store',
      note: 'Học phần vừa sync không tồn tại hoặc không có thẻ trong store.',
    }
  }

  if (postSyncSet.cards.length !== cards.length) {
    return {
      pass: false,
      status: 'card_count_mismatch',
      note: `Số lượng thẻ trong store (${postSyncSet.cards.length}) không khớp với kết quả sync (${cards.length}).`,
    }
  }

  const newFetchedAt = postSyncSet.fetchedAt || syncedResult.data?.fetchedAt
  if (!newFetchedAt) {
    return {
      pass: false,
      status: 'missing_fetched_at',
      note: 'fetchedAt mới không tồn tại sau khi sync.',
    }
  }

  // Reject unchanged cached ready
  if (previousFetchedAt && newFetchedAt === previousFetchedAt) {
    return {
      pass: false,
      status: 'cached_unchanged',
      note: `Rejected unchanged cached ready: newFetchedAt (${newFetchedAt}) is identical to previousFetchedAt (${previousFetchedAt}).`,
    }
  }

  const newFetchedAtMs = new Date(newFetchedAt).getTime()
  if (Number.isNaN(newFetchedAtMs)) {
    return {
      pass: false,
      status: 'invalid_timestamp',
      note: `Rejected invalid fetchedAt timestamp: ${newFetchedAt}.`,
    }
  }

  if (syncStart && newFetchedAtMs < syncStart - 2000) {
    return {
      pass: false,
      status: 'stale_timestamp',
      note: `Rejected stale fetchedAt: newFetchedAt (${newFetchedAt}) is older than sync start time (${new Date(syncStart).toISOString()}).`,
    }
  }

  return {
    pass: true,
    status: 'ready',
    cardCount: postSyncSet.cards.length,
    newFetchedAt,
    previousFetchedAt,
  }
}
