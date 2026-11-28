// Test utility: derives the Hasura-style GraphQL API that Envio exposes from services/indexer/schema.graphql, so query
// documents can be validated offline. Envio naming conventions modelled here:
//   - every entity is a root field (list: `Entity(where, order_by, limit, offset)`, by key: `Entity_by_pk(id)`),
//   - `ID` -> String, `BigInt` -> numeric, enums are Postgres enums with their own comparison input,
//   - a relation field `x: Other` also has a scalar column `x_id`; `@derivedFrom` fields are array relationships,
//   - `chain_metadata` is Envio's built-in progress table.
// The result is a model of the endpoint, not the endpoint itself; the live smoke test (D6) is the final check.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildSchema, parse, type DefinitionNode, type FieldDefinitionNode, type GraphQLSchema, type TypeNode } from "graphql";

export const INDEXER_SCHEMA_PATH = resolve(process.cwd(), "../../services/indexer/schema.graphql") // vitest runs with cwd = apps/web;

const SCALARS = new Set(["ID", "String", "Int", "Boolean", "BigInt"]);

function typeName(t: TypeNode): string {
  return t.kind === "NamedType" ? t.name.value : typeName(t.type);
}
const isList = (t: TypeNode): boolean => (t.kind === "ListType" ? true : t.kind === "NonNullType" ? isList(t.type) : false);
const isNonNull = (t: TypeNode) => t.kind === "NonNullType";
const gqlScalar = (n: string) => (n === "ID" ? "String" : n === "BigInt" ? "numeric" : n);

export function buildHasuraSchema(sdlSource: string = readFileSync(INDEXER_SCHEMA_PATH, "utf8")): GraphQLSchema {
  const doc = parse(sdlSource);
  const defs: readonly DefinitionNode[] = doc.definitions;
  const enums = defs.filter((d) => d.kind === "EnumTypeDefinition");
  const enumNames = new Set(enums.map((e) => e.name.value));
  const objects = defs.filter((d) => d.kind === "ObjectTypeDefinition");
  const entityNames = new Set(objects.map((o) => o.name.value));

  const out: string[] = ["scalar numeric", "enum order_by { asc desc }"];
  for (const s of ["String", "Int", "Boolean", "numeric"]) {
    out.push(`input ${s}_comparison_exp { _eq: ${s} _neq: ${s} _in: [${s}!] _nin: [${s}!] _gt: ${s} _gte: ${s} _lt: ${s} _lte: ${s} _is_null: Boolean }`);
  }
  for (const e of enums) {
    const n = e.name.value;
    out.push(`enum ${n} { ${(e.values ?? []).map((v) => v.name.value).join(" ")} }`);
    out.push(`input ${n}_comparison_exp { _eq: ${n} _neq: ${n} _in: [${n}!] _nin: [${n}!] _is_null: Boolean }`);
  }
  const query: string[] = [];

  for (const o of objects) {
    const T = o.name.value;
    const type: string[] = [];
    const bool: string[] = [`_and: [${T}_bool_exp!]`, `_or: [${T}_bool_exp!]`, `_not: ${T}_bool_exp`];
    const order: string[] = [];
    for (const f of (o.fields ?? []) as readonly FieldDefinitionNode[]) {
      const n = f.name.value;
      const base = typeName(f.type);
      const bang = isNonNull(f.type) ? "!" : "";
      if (SCALARS.has(base) || enumNames.has(base)) {
        const t = enumNames.has(base) ? base : gqlScalar(base);
        type.push(`${n}: ${t}${bang}`);
        bool.push(`${n}: ${t}_comparison_exp`);
        order.push(`${n}: order_by`);
      } else if (entityNames.has(base)) {
        if (isList(f.type)) {
          type.push(`${n}(where: ${base}_bool_exp, order_by: [${base}_order_by!], limit: Int, offset: Int): [${base}!]!`);
          bool.push(`${n}: ${base}_bool_exp`);
        } else {
          type.push(`${n}: ${base}${bang}`, `${n}_id: String${bang}`);
          bool.push(`${n}: ${base}_bool_exp`, `${n}_id: String_comparison_exp`);
          order.push(`${n}: ${base}_order_by`, `${n}_id: order_by`);
        }
      } else {
        throw new Error(`schema.graphql: ${T}.${n} references unknown type ${base}`);
      }
    }
    out.push(`type ${T} { ${type.join(" ")} }`, `input ${T}_bool_exp { ${bool.join(" ")} }`, `input ${T}_order_by { ${order.join(" ")} }`);
    query.push(`${T}(where: ${T}_bool_exp, order_by: [${T}_order_by!], limit: Int, offset: Int): [${T}!]!`, `${T}_by_pk(id: String!): ${T}`);
  }

  out.push(
    "type chain_metadata { chain_id: Int! start_block: Int! end_block: Int block_height: Int! first_event_block_number: Int latest_processed_block: Int num_events_processed: Int is_hyper_sync: Boolean! num_batches_fetched: Int! latest_fetched_block_number: Int! timestamp_caught_up_to_head_or_endblock: String }",
    "input chain_metadata_bool_exp { _and: [chain_metadata_bool_exp!] _or: [chain_metadata_bool_exp!] _not: chain_metadata_bool_exp chain_id: Int_comparison_exp block_height: Int_comparison_exp latest_processed_block: Int_comparison_exp is_hyper_sync: Boolean_comparison_exp }",
    "input chain_metadata_order_by { chain_id: order_by block_height: order_by latest_processed_block: order_by }",
  );
  query.push("chain_metadata(where: chain_metadata_bool_exp, order_by: [chain_metadata_order_by!], limit: Int, offset: Int): [chain_metadata!]!");
  out.push(`type Query { ${query.join(" ")} }`, "schema { query: Query }");
  return buildSchema(out.join("\n"));
}
