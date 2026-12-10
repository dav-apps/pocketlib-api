import type {
	PrismaClient,
	StoreBookRelease
} from "../generated/prisma/client.js"
import { throwApiError, throwValidationError } from "../utils.js"
import { apiErrors, validationErrors } from "../errors.js"

export function checkPropertiesForPublishing(
	storeBookRelease: StoreBookRelease
) {
	let errors = []

	if (storeBookRelease.description == null) {
		errors.push(validationErrors.cannotPublishStoreBookWithoutDescription)
	}

	if (storeBookRelease.coverId == null) {
		errors.push(validationErrors.cannotPublishStoreBookWithoutCover)
	}

	if (storeBookRelease.fileId == null) {
		errors.push(validationErrors.cannotPublishStoreBookWithoutFile)
	}

	if (
		storeBookRelease.printCoverId == null ||
		storeBookRelease.printFileId == null
	) {
		errors.push(
			validationErrors.cannotPublishStoreBookWithIncompletePrintFiles
		)
	} else if (storeBookRelease.printPrice == 0) {
		errors.push(validationErrors.cannotPublishStoreBookWithFreePrintBook)
	}

	throwValidationError(...errors)
}

export async function getCategoryIds(
	prisma: PrismaClient,
	categoryKeys: string[]
): Promise<bigint[]> {
	let ids: bigint[] = []

	for (let key of categoryKeys) {
		let category = await prisma.category.findFirst({
			where: { key }
		})

		if (category != null) {
			ids.push(category.id)
		}
	}

	return ids
}

export async function validateStoreBooksParam(
	prisma: PrismaClient,
	storeBooks: string[],
	language: string
): Promise<bigint[]> {
	if (storeBooks == null) {
		return []
	}

	let storeBookIds = []

	for (let uuid of storeBooks) {
		// Get the store book
		let storeBook = await prisma.storeBook.findFirst({ where: { uuid } })

		if (storeBook == null) {
			throwApiError(apiErrors.storeBookDoesNotExist)
		}

		if (storeBook.language != language) {
			throwApiError(apiErrors.storeBookLanguageNotMatching)
		}

		storeBookIds.push(storeBook.id)
	}

	return storeBookIds
}
