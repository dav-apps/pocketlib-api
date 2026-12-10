import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	it,
	vi
} from "vitest"
import nock from "nock"
import { createPrismaClient } from "../../src/prisma.js"
import { createApp } from "../../src/app.js"
import { testDependencies } from "../helpers/dependencies.js"
import { getTestDatabaseUrl } from "../../scripts/test-database.mjs"

const prisma = createPrismaClient(getTestDatabaseUrl())
const context = { ...testDependencies(), prisma }
let app: Awaited<ReturnType<typeof createApp>>
const mvbIds = ["vlb-1", "vlb-2", "vlb-3"]

beforeAll(async () => {
	app = await createApp(context)
})
beforeEach(async () => {
	vi.stubEnv("VLB_METADATA_TOKEN", "test-vlb-token")
	await prisma.vlbItem.deleteMany()
})
afterEach(() => vi.unstubAllEnvs())
afterAll(async () => {
	try {
		await app?.server.stop()
		await prisma.vlbItem.deleteMany()
	} finally {
		await prisma.$disconnect()
	}
})

it("fetches each VLB product once per request, even for several fields", async () => {
	const vlb = nock("https://api.vlb.de")
		.get("/api/v2/products")
		.query(true)
		.reply(200, {
			totalElements: mvbIds.length,
			content: mvbIds.map(productId => ({
				productId,
				title: `Title ${productId}`,
				isbn: "9781234567890",
				mainDescription: "Short",
				priceEurD: 10,
				publicationDate: "01.01.2026"
			}))
		})
	for (const productId of mvbIds)
		vlb.get(`/api/v2/product/${productId}`)
			.once()
			.reply(200, {
				productId,
				textContents: [{ textType: "03", text: `About ${productId}` }],
				languages: [{ languageRole: "01", languageCode: "ger" }],
				contributors: []
			})

	const result = await app.server.executeOperation(
		{
			query: `{ listVlbItems(vlbPublisherId: "publisher", limit: 3) { total items { title description language } } }`
		},
		{ contextValue: { ...context, user: null } }
	)

	if (result.body.kind !== "single") throw new Error("Expected single result")
	expect(result.body.singleResult.errors).toBeUndefined()
	expect(result.body.singleResult.data.listVlbItems).toEqual({
		total: 3,
		items: mvbIds.map(productId => ({
			title: `Title ${productId}`,
			description: `About ${productId}`,
			language: "de"
		}))
	})
	// Every interceptor answers once, so a second fetch of a product would have failed
	expect(vlb.isDone()).toBe(true)
	expect(await prisma.vlbItem.count()).toBe(3)
})
