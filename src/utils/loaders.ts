import DataLoader from "dataloader"
import type {
	PrismaClient,
	StoreBookRelease
} from "../generated/prisma/client.js"
import { getProduct } from "./vlbApi.js"
import type { Loaders } from "../types.js"

// One set of loaders per request context, so the items of a list are loaded together.
const loaders = new WeakMap<object, Loaders>()

// Database loaders only batch: a mutation can change rows between two loads of one request.
// Waiting until setImmediate also batches loads that resume from separate cache replies.
const batchOnly = {
	cache: false,
	batchScheduleFn: (callback: () => void) => setImmediate(callback)
}

export function getLoaders(context: { prisma: PrismaClient }): Loaders {
	let result = loaders.get(context)
	if (result != null) return result

	const prisma = context.prisma
	const latestRelease = new DataLoader<bigint, StoreBookRelease>(
		ids => loadLatestReleases(prisma, ids),
		batchOnly
	)

	result = {
		latestRelease,
		publishedRelease: new DataLoader(
			ids => loadPublishedReleases(prisma, latestRelease, ids),
			batchOnly
		),
		storeBookCover: new DataLoader(
			async ids =>
				byId(ids, await prisma.storeBookCover.findMany(whereIdIn(ids))),
			batchOnly
		),
		storeBookFile: new DataLoader(
			async ids =>
				byId(ids, await prisma.storeBookFile.findMany(whereIdIn(ids))),
			batchOnly
		),
		storeBookPrintCover: new DataLoader(
			async ids =>
				byId(
					ids,
					await prisma.storeBookPrintCover.findMany(whereIdIn(ids))
				),
			batchOnly
		),
		storeBookPrintFile: new DataLoader(
			async ids =>
				byId(ids, await prisma.storeBookPrintFile.findMany(whereIdIn(ids))),
			batchOnly
		),
		// VLB data is read only, so one request fetches each product once.
		vlbProduct: new DataLoader(
			mvbIds => Promise.all(mvbIds.map(id => getProduct(id))),
			{ batchScheduleFn: batchOnly.batchScheduleFn }
		)
	}

	loaders.set(context, result)
	return result
}

function whereIdIn(ids: readonly bigint[]) {
	return { where: { id: { in: [...ids] } } }
}

function byId<T extends { id: bigint }>(ids: readonly bigint[], rows: T[]) {
	const rowsById = new Map(rows.map(row => [row.id, row]))
	return ids.map(id => rowsById.get(id) ?? null)
}

/** Keeps the first release of each store book, so the order of the query decides */
function firstPerStoreBook(
	ids: readonly bigint[],
	releases: StoreBookRelease[]
) {
	const result = new Map<bigint, StoreBookRelease>()

	for (const release of releases)
		if (!result.has(release.storeBookId))
			result.set(release.storeBookId, release)

	return ids.map(id => result.get(id) ?? null)
}

async function loadLatestReleases(
	prisma: PrismaClient,
	storeBookIds: readonly bigint[]
) {
	const releases = await prisma.storeBookRelease.findMany({
		where: { storeBookId: { in: [...storeBookIds] } },
		orderBy: { id: "desc" }
	})

	return firstPerStoreBook(storeBookIds, releases)
}

async function loadPublishedReleases(
	prisma: PrismaClient,
	latestRelease: DataLoader<bigint, StoreBookRelease>,
	storeBookIds: readonly bigint[]
) {
	const releases = await prisma.storeBookRelease.findMany({
		where: { storeBookId: { in: [...storeBookIds] }, status: "published" },
		orderBy: [{ publishedAt: "desc" }, { id: "desc" }]
	})
	const published = firstPerStoreBook(storeBookIds, releases)

	// Books without a published release fall back to their latest release
	return Promise.all(
		published.map(
			(release, i) => release ?? latestRelease.load(storeBookIds[i])
		)
	)
}
