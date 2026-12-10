import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi
} from "vitest"
import { randomUUID } from "node:crypto"
import { createPrismaClient } from "../../src/prisma.js"
import { createApp } from "../../src/app.js"
import { testDependencies } from "../helpers/dependencies.js"
import { clearBooks, seedBook } from "../helpers/books.js"
import { getTestDatabaseUrl } from "../../scripts/test-database.mjs"
import { listAuthors } from "../../src/resolvers/author.js"
const prisma = createPrismaClient(getTestDatabaseUrl())
const context = { ...testDependencies(), prisma }
let app: Awaited<ReturnType<typeof createApp>>
let german: Awaited<ReturnType<typeof seedBook>>,
	english: Awaited<ReturnType<typeof seedBook>>,
	hidden: Awaited<ReturnType<typeof seedBook>>,
	review: Awaited<ReturnType<typeof seedBook>>
async function clean() {
	await prisma.storeBookSeries.deleteMany()
	await clearBooks(prisma)
	await prisma.categoryName.deleteMany()
	await prisma.category.deleteMany()
	await prisma.publisher.deleteMany()
}
beforeAll(async () => {
	app = await createApp(context)
})
beforeEach(async () => {
	await clean()
	german = await seedBook(prisma, "published", "published")
	english = await seedBook(prisma, "published", "published")
	hidden = await seedBook(prisma, "hidden", "published")
	review = await seedBook(prisma, "review", "unpublished")
	await prisma.storeBook.update({
		where: { id: english.book.id },
		data: { language: "en" }
	})
	await prisma.storeBookRelease.update({
		where: { id: german.release.id },
		data: {
			title: "German story",
			description: "A wonderful journey",
			isbn: "9781234567890"
		}
	})
	const category = await prisma.category.create({
		data: {
			uuid: randomUUID(),
			userId: 1n,
			key: "fiction",
			releases: {
				connect: [german.release, english.release, hidden.release].map(
					({ id }) => ({ id })
				)
			}
		}
	})
	await prisma.categoryName.createMany({
		data: [
			{
				uuid: randomUUID(),
				userId: 1n,
				categoryId: category.id,
				language: "en",
				name: "Fiction"
			},
			{
				uuid: randomUUID(),
				userId: 1n,
				categoryId: category.id,
				language: "de",
				name: "Belletristik"
			}
		]
	})
})
afterAll(async () => {
	try {
		await app?.server.stop()
		await clean()
	} finally {
		await prisma.$disconnect()
	}
})
async function execute(query: string, userId?: number) {
	const result = await app.server.executeOperation(
		{ query },
		{
			contextValue: {
				...context,
				user: userId == null ? null : ({ Id: userId } as never)
			}
		}
	)
	if (result.body.kind !== "single") throw new Error("Expected single result")
	return result.body.singleResult
}
async function list(args = "", userId?: number) {
	const result = await execute(
		`{ listStoreBooks${args ? `(${args})` : ""} { total items { uuid title language status } } }`,
		userId
	)
	expect(result.errors).toBeUndefined()
	return result.data.listStoreBooks as {
		total: number
		items: { uuid: string; title: string; language: string; status: string }[]
	}
}
describe("catalog queries", () => {
	it("paginates published books with a stable order and unpaginated total", async () => {
		const first = await list("limit: 1, offset: 0")
		const second = await list("limit: 1, offset: 1")
		expect(first.total).toBe(2)
		expect(first.items.map(item => item.uuid)).toEqual([english.book.uuid])
		expect(second.items.map(item => item.uuid)).toEqual([german.book.uuid])
		expect((await list("offset: 100")).items).toEqual([])
	})
	it("normalizes nonpositive limits and negative offsets", async () => {
		expect((await list("limit: 0, offset: -1")).items).toHaveLength(2)
	})
	it.each([
		'languages: ["de"]',
		'categories: ["fiction"], languages: ["de"]',
		'query: "JOURNEY", languages: ["de"]',
		'query: "9781234567890"'
	])("applies filters %s", async args => {
		const result = await list(args)
		expect(result.total).toBe(1)
		expect(result.items[0].uuid).toBe(german.book.uuid)
	})
	it("excludes hidden books even when filtering by category", async () => {
		const result = await list('categories: ["fiction"]')
		expect(result.total).toBe(2)
		expect(result.items.map(item => item.uuid)).not.toContain(
			hidden.book.uuid
		)
	})
	it("does not match private draft titles in public search", async () => {
		await prisma.storeBookRelease.create({
			data: {
				uuid: randomUUID(),
				userId: 42n,
				storeBookId: german.book.id,
				title: "Secret draft",
				status: "unpublished"
			}
		})
		expect((await list('query: "Secret draft"')).total).toBe(0)
	})
	it("random selection respects visibility and language filters", async () => {
		const result = await list('random: true, languages: ["de"], limit: 10')
		expect(result.items.map(item => item.uuid)).toEqual([german.book.uuid])
	})
	it.each([undefined, 42])(
		"restricts the review list for user %s even with category filters",
		async userId => {
			const result = await execute(
				'{ listStoreBooks(inReview: true, categories: ["fiction"]) { total } }',
				userId
			)
			expect(result.errors?.[0].extensions.code).toBe(
				userId == null ? "NOT_AUTHENTICATED" : "ACTION_NOT_ALLOWED"
			)
		}
	)
	it("lets admins review books owned by other users", async () => {
		expect(
			(await list("inReview: true", 1)).items.map(item => item.uuid)
		).toEqual([review.book.uuid])
	})
	it("retrieves the same publisher by UUID and slug and handles a missing item", async () => {
		const publisher = await prisma.publisher.create({
			data: {
				uuid: randomUUID(),
				userId: 42n,
				slug: "example-publisher",
				name: "Example"
			}
		})
		const result = await execute(
			`{ byId: retrievePublisher(uuid: "${publisher.uuid}") { name } bySlug: retrievePublisher(uuid: "example-publisher") { name } missing: retrievePublisher(uuid: "missing") { uuid } }`
		)
		expect(result.errors).toBeUndefined()
		expect(result.data).toEqual({
			byId: { name: "Example" },
			bySlug: { name: "Example" },
			missing: null
		})
	})
	it("paginates publishers independently of their total", async () => {
		await prisma.publisher.createMany({
			data: ["First", "Second", "Third"].map(name => ({
				uuid: randomUUID(),
				userId: 42n,
				name
			}))
		})
		const result = await execute(
			"{ listPublishers(limit: 1, offset: 1) { total items { name } } }"
		)
		expect(result.errors).toBeUndefined()
		expect(result.data.listPublishers).toEqual({
			total: 3,
			items: [{ name: "Second" }]
		})
	})
	it("resolves localized category names through the schema", async () => {
		const result = await execute(
			'{ listCategories { total items { key name(language: "de") { name language } names(limit: 1) { total items { language } } } } }'
		)
		expect(result.errors).toBeUndefined()
		expect(result.data.listCategories).toMatchObject({
			total: 1,
			items: [
				{
					key: "fiction",
					name: { name: "Belletristik", language: "de" },
					names: { total: 2, items: expect.any(Array) }
				}
			]
		})
	})
})

describe("store book fields", () => {
	it("loads the releases and covers of a listed page in batched queries", async () => {
		const releases = vi.spyOn(prisma.storeBookRelease, "findMany")
		const releaseLookups = vi.spyOn(prisma.storeBookRelease, "findFirst")
		const covers = vi.spyOn(prisma.storeBookCover, "findMany")
		const result = await execute(
			"{ listStoreBooks { items { uuid title cover { uuid url } } } }"
		)
		const counts = [
			releases.mock.calls.length,
			releaseLookups.mock.calls.length,
			covers.mock.calls.length
		]
		vi.restoreAllMocks()
		expect(result.errors).toBeUndefined()
		expect(result.data.listStoreBooks).toEqual({
			items: [english, german].map(({ book, cover }) => ({
				uuid: book.uuid,
				title: expect.any(String),
				cover: { uuid: cover.uuid, url: expect.any(String) }
			}))
		})
		// One query for the list data, one for the cover fields
		expect(counts).toEqual([2, 0, 1])
	})

	it("shows the categories of the published release, not of a newer draft", async () => {
		const draftCategory = await prisma.category.create({
			data: { uuid: randomUUID(), userId: 1n, key: "draft-only" }
		})
		await prisma.storeBookRelease.create({
			data: {
				uuid: randomUUID(),
				userId: 42n,
				storeBookId: german.book.id,
				title: "Draft",
				status: "unpublished",
				categories: { connect: { id: draftCategory.id } }
			}
		})
		const result = await execute(
			`{ retrieveStoreBook(uuid: "${german.book.uuid}") { categories { total items { key } } } }`
		)
		expect(result.errors).toBeUndefined()
		expect(result.data.retrieveStoreBook).toEqual({
			categories: { total: 1, items: [{ key: "fiction" }] }
		})
	})

	it("counts only the series of the book and applies limit and offset", async () => {
		const { authorId } = await prisma.storeBookCollection.findUnique({
			where: { id: german.book.collectionId }
		})
		// Created one after another, so the ids follow the names
		const series = []
		for (const name of ["First", "Second", "Other"])
			series.push(
				await prisma.storeBookSeries.create({
					data: {
						uuid: randomUUID(),
						userId: 42n,
						authorId,
						name,
						language: "de",
						storeBooks:
							name === "Other"
								? undefined
								: { connect: { id: german.book.id } }
					}
				})
			)
		const result = await execute(
			`{ retrieveStoreBook(uuid: "${german.book.uuid}") { all: series { total items { name } } page: series(limit: 1, offset: 1) { total items { name } } } }`
		)
		expect(result.errors).toBeUndefined()
		expect(result.data.retrieveStoreBook).toEqual({
			all: {
				total: 2,
				items: [{ name: series[0].name }, { name: series[1].name }]
			},
			page: { total: 2, items: [{ name: series[1].name }] }
		})
	})

	it("returns all releases by default and pages them when asked", async () => {
		await prisma.storeBookRelease.create({
			data: {
				uuid: randomUUID(),
				userId: 42n,
				storeBookId: german.book.id,
				title: "Second release",
				status: "published",
				publishedAt: new Date("2026-02-01")
			}
		})
		const result = await execute(
			`{ retrieveStoreBook(uuid: "${german.book.uuid}") { all: releases { total items { title } } page: releases(limit: 1, offset: 1) { total items { title } } } }`,
			1
		)
		expect(result.errors).toBeUndefined()
		expect(result.data.retrieveStoreBook).toEqual({
			all: {
				total: 2,
				items: [{ title: "Second release" }, { title: "German story" }]
			},
			page: { total: 2, items: [{ title: "German story" }] }
		})
	})

	it("returns no files for a book without any release", async () => {
		await prisma.storeBookRelease.deleteMany({
			where: { storeBookId: german.book.id }
		})
		const result = await execute(
			`{ retrieveStoreBook(uuid: "${german.book.uuid}") { cover { uuid } file { uuid } printCover { uuid } printFile { uuid } categories { total } } }`
		)
		expect(result.errors).toBeUndefined()
		expect(result.data.retrieveStoreBook).toEqual({
			cover: null,
			file: null,
			printCover: null,
			printFile: null,
			categories: { total: 0 }
		})
	})

	it("does not cache a random selection of authors", async () => {
		const result = await listAuthors(null, { random: true, limit: 1 }, {
			...context,
			user: null
		} as never)
		expect(result.caching).toBe(false)
		expect(result.data.items).toHaveLength(1)
	})
})
