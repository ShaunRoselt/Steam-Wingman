import { readFile, unlink, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const catalog = new URL('../catalog/', import.meta.url)
const catalogs = ['games', 'software']
const metadataFile = new URL('metadata.json', catalog)
const endpoint = 'https://api.steampowered.com/IStoreService/GetAppList/v1/'

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function isAppId(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff
}

async function fetchPage(apiKey, category, since, cursor) {
  const params = new URLSearchParams({
    input_json: JSON.stringify({
      include_games: category === 'games',
      include_software: category === 'software',
      include_dlc: false,
      include_videos: false,
      include_hardware: false,
      max_results: 50000,
      if_modified_since: since || undefined,
      last_appid: cursor || undefined,
    }),
  })

  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${endpoint}?${params}`, {
      headers: { 'x-webapi-key': apiKey },
      signal: AbortSignal.timeout(60_000),
      redirect: 'error',
    })

    if (response.ok) return (await response.json()).response
    await response.body?.cancel()

    if (attempt === 3 || (response.status !== 429 && response.status < 500)) {
      throw new Error(`Steam GetAppList returned HTTP ${response.status}`)
    }
    await delay(5000 * attempt)
  }
}

async function collectApps(apiKey, category, lastFetchTimestamp) {
  const file = new URL(`${category}.json`, catalog)
  const existing = await readJson(file) ?? []
  if (!Array.isArray(existing) || !existing.every(isAppId)) {
    throw new Error(`The existing ${category} catalog contains invalid App IDs.`)
  }

  // A new category must fetch its full catalog before using an incremental checkpoint.
  const since = existing.length ? lastFetchTimestamp : 0
  const ids = new Set(existing)
  let cursor = 0
  let appsReceived = 0

  while (true) {
    const page = await fetchPage(apiKey, category, since, cursor)
    if (!page || !Array.isArray(page.apps) || !page.apps.every(app => isAppId(app?.appid))) {
      throw new Error('Steam returned an invalid app list.')
    }
    appsReceived += page.apps.length
    for (const app of page.apps) ids.add(app.appid)

    if (!page.have_more_results) break
    if (!isAppId(page.last_appid) || page.last_appid <= cursor || page.apps.length === 0) {
      throw new Error('Steam did not advance the app list cursor.')
    }
    cursor = page.last_appid
    await delay(1000)
  }

  if (ids.size === 0) throw new Error(`Steam returned an empty initial ${category} catalog.`)

  return {
    file,
    apps: [...ids].sort((a, b) => a - b),
    appsReceived,
    appsAdded: ids.size - existing.length,
  }
}

async function updateCatalog() {
  const apiKey = process.env.STEAM_API_KEY
  if (!apiKey) throw new Error('Set the STEAM_API_KEY Actions secret before running this workflow.')

  // Keep an overlap so updates during pagination are picked up on the next run.
  const startedAt = new Date()
  const metadata = await readJson(metadataFile)
  const since = metadata?.lastFetchTimestamp ?? 0
  const entries = []
  for (const category of catalogs) {
    entries.push(await collectApps(apiKey, category, since))
  }

  const [games, software] = entries
  if (entries.every(entry => entry.appsReceived === 0)) {
    console.log('Steam returned no catalog changes.')
    return
  }

  for (const { file, apps } of entries) {
    await writeFile(file, JSON.stringify(apps, null, 2) + '\n')
  }
  await writeFile(metadataFile, JSON.stringify({
    lastFetchTimestamp: Math.floor(startedAt.getTime() / 1000) - 1,
    lastUpdateDate: new Date().toISOString(),
    totalGames: games.apps.length,
    totalSoftware: software.apps.length,
    lastRunStats: {
      games: { appsReceived: games.appsReceived, appsAdded: games.appsAdded },
      software: { appsReceived: software.appsReceived, appsAdded: software.appsAdded },
    },
  }, null, 2) + '\n')

  // Remove the legacy combined snapshot only after both replacements were generated.
  await unlink(new URL('apps.json', catalog)).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  console.log(`Catalog contains ${games.apps.length} games and ${software.apps.length} software apps.`)
}

try {
  await updateCatalog()
} catch (error) {
  console.error(`Catalog update failed: ${error.message}`)
  process.exitCode = 1
}
