# pocketlib-api

## Ordnerstruktur

- `src/services/` enthält nur Klassen, die als Service in den `ResolverContext` gelegt werden, und eine Basisklasse, von der solche Services erben.
- Alles andere, etwa einzelne Funktionen, Factory-Funktionen und Klassen, die kein Context-Service sind, kommt nach `src/utils.ts` oder in eine passende Datei in `src/utils/`, nach Fachgebiet gruppiert (z. B. `src/utils/validation.ts`, `src/utils/vlbApi.ts`, `src/utils/storeBooks.ts`).
- Typen und Interfaces kommen nach `src/types.ts`.
- `src/endpoints/` enthält die HTTP-REST-Endpunkte, z. B. Datei-Uploads und Webhooks.

## GraphQL-Schema und Resolver

- `src/typeDefs.ts` enthält das gesamte Schema als einen Template-String. `src/resolvers.ts` ist die einzige Stelle, an der die Resolver-Map (`Query`, `Mutation` und Feld-Resolver je Typ) zusammengesetzt wird. Eine neue Query, Mutation oder ein neuer Feld-Resolver wird in der passenden Datei `src/resolvers/<typ>.ts` definiert, in `src/resolvers.ts` eingetragen und in `src/typeDefs.ts` ins Schema aufgenommen.
- Je GraphQL-Typ mit Resolvern gibt es eine Datei in `src/resolvers/`. Sie enthält nur die Query-, Mutation- und Feld-Resolver dieses Typs. Resolver verschiedener Typen bleiben in getrennten Dateien, auch wenn ihre Namen oder Funktionen zusammengehören.
- Dateien in `src/resolvers/` enthalten nur Funktionen, die als GraphQL-Resolver aufgerufen werden. Hilfsfunktionen und Typen gehören nicht in Resolver-Dateien.
- Queries und Mutations heißen nach dem Typ, den sie zurückgeben: `retrieve<Typ>` für ein Objekt, `list<Typen>` für eine Liste mit Seiten, `search<Typen>` für eine Suche, `create<Typ>`, `update<Typ>`, `delete<Typ>` und `createOrUpdate<Typ>` für ein Upsert. Der Name richtet sich nach dem zurückgegebenen Typ, nicht nach der Seite oder dem Ablauf, der ihn benutzt. Was kein einfaches CRUD ist, bekommt ein beschreibendes Verb. Nie ein bloßes Substantiv und nie ein Präfix `save` oder `get`.
- Queries, die eine Liste liefern, haben die Form `{ total, items }` (siehe `List<T>` in `src/types.ts`) und laden sie mit `prisma.$transaction([count, findMany])`, damit `total` zur Seite passt.
- Jedes Feld, das eine Liste liefert, in Queries wie in Objekttypen, nutzt einen Typ `<Typ>List` (`{ total, items }`, z. B. `StoreBookList`), nie ein bloßes `[Typ!]!`. Das Feld heißt nach seinem Inhalt, z. B. `releases: StoreBookReleaseList!`.
- Queries und Mutations bekommen ihre Parameter direkt als Argumente, nicht in einem einzelnen `input: SomeInput!`. Input-Typen gibt es nur für Listeneinträge oder verschachtelte Strukturen.
- Zugehörige Objekte werden verschachtelt zurückgegeben, nicht als flache Felder mit Präfix: `author { firstName lastName }` statt `authorFirstName`. Das gilt nur für Objekttypen; Argumente von Queries und Mutations bleiben flach. Wo Daten ohne Login erreichbar sind, ist der verschachtelte Typ nicht der vollständige Typ mit all seinen Feld-Resolvern, sondern ein eigener, kleiner Typ mit nur den öffentlichen Feldern.
- GraphQL-Felder und Prisma-Relationen heißen nach ihrem Typ in lowerCamelCase, nie mit einem allgemeinen Namen: `storeBooks` statt `books`. Listen bekommen den Plural des Typs. Nur wenn ein Model mehrere Relationen auf dasselbe Model hat, heißt jede nach ihrer Rolle.
- Im Schema ist alles typisiert. `JSON`/`JSONObject` in Feldern und Argumenten vermeiden; Daten als Objekttypen, Enums und Listen modellieren und in Prisma als Spalten oder Kind-Model statt `Json`. `JSON` nur, wo die Struktur wirklich offen ist und die API sie nicht kennt.
- Dateien (PDFs, Bilder, Exporte, …) werden nie als Inhalt eines Felds zurückgegeben, weder als Base64 noch als anderer String. Die Datei wird gespeichert und nur ihre URL zurückgegeben.
- In `src/typeDefs.ts` kommen neue Objekttypen unter alle bestehenden Objekttypen, neue Enums unter alle bestehenden Enums und neue Inputs unter alle bestehenden Inputs, nie an den Anfang oder in die Mitte eines Abschnitts.
- Resolver, die Daten zu mehreren Objekten einer Liste laden, nutzen die DataLoader aus `src/utils/loaders.ts` (`getLoaders(context)`) statt einer Abfrage pro Objekt.

## Fehler

- `src/errors.ts` definiert `apiErrors`, ein Verzeichnis benannter Fehler (`{ code, message, status? }`). Resolver werfen sie mit `throwApiError(error)` aus `src/utils.ts`. Der Fehler wird zu einem `GraphQLError` mit dem `code` in `extensions`; Fehler stehen im Body der Antwort.
- Fehler bei der Prüfung einzelner Eingaben werden mit `throwValidationError(...messages)` geworfen, das alle Meldungen gesammelt unter einem Fehler zurückgibt. Die Meldungen stehen in `validationErrors` in `src/errors.ts`, die Prüffunktionen liefern eine Fehlermeldung oder `undefined`.
- `throwApiError` bekommt nur einen vordefinierten Eintrag aus `apiErrors`, unverändert. Nie `message` oder andere Felder mit einem Spread überschreiben. Braucht ein Fall einen eigenen Text, kommt ein neuer benannter Fehler mit eigenem Code nach `src/errors.ts`.

## Code-Stil

- Kommentare kurz halten, möglichst ein oder zwei Zeilen, und unnötige Kommentare vermeiden. `prisma/schema.prisma` und `src/typeDefs.ts` enthalten keine Kommentare.
- Module und Typen mit `import`-Anweisungen am Dateianfang importieren. Kein `await import(...)` und keine Inline-Typimporte wie `import("../types.js").StoreBook` im Quellcode. Einzige Ausnahme ist `typeof import(...)` für `importOriginal` in `vi.mock`.
- Prettier gemäß `.prettierrc.json`: Tabs, keine Semikolons, keine Trailing Commas, `arrowParens: avoid`.
- Testdateien heißen `*.test.ts` in kebab-case und importieren Quellmodule über ihren `.js`-Pfad, wie der Quellcode.
