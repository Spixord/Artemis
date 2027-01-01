# Graph Compilation and Intermediate Representation

## 1. Purpose

The graph compiler turns a procedural node graph (`Graph`) into a flat, linear program (`Tape`) that the execution
runtime
can run without knowing anything about nodes, ports or connections.

The compiler is a **pure, single-pass** translation. It reads the graph and the registries, and produces a new Tape
every time. It holds no state between compilations and does not execute anything.

## 2. Input and Output

### Input: `Graph`

This is the contract between the editor and the engine. The client serializes it as JSON.

**`Graph`**: the whole procedural graph.

| Field         | Type                      | Meaning                                                  |
|---------------|---------------------------|----------------------------------------------------------|
| `nodes`       | `Vec<NodeInstance>`       | Every node in the graph. **Must be in dependency order** |
| `connections` | `Vec<Connection>`         | Every edge between node ports.                           |
| `scopes`      | `Option<Vec<GraphScope>>` | Editor-level grouping. Ignored by the compiler.          |

**`NodeInstance`**: one placed node.

| Field      | Type                        | Meaning                                                                                                        |
|------------|-----------------------------|----------------------------------------------------------------------------------------------------------------|
| `id`       | `u32`                       | Unique id of this node within the graph. Used as the key in nearly every `Tape` lookup.                        |
| `def_id`   | `NodeId`                    | Which node *definition* this is an instance of. Resolved in the core registry first, then the plugin registry. |
| `name`     | `String`                    | Display name. Not used by the compiler.                                                                        |
| `metadata` | `Option<serde_json::Value>` | Opaque per-node data, copied onto every op the node emits (`Tape::metadata`) for handlers to read.             |
| `scope`    | `Option<u32>`               | Id of the enclosing `GraphScope`. Not used by the compiler.                                                    |
| `inputs`   | `Vec<NodeInputValue>`       | Literal values the user set on input ports. Ports without an entry use the definition's default.               |

**`NodeInputValue`**: a literal for one input port.

| Field   | Type                | Meaning                                                                                                                         |
|---------|---------------------|---------------------------------------------------------------------------------------------------------------------------------|
| `port`  | `u32`               | Index of the input port in the node definition.                                                                                 |
| `value` | `serde_json::Value` | The literal. Interpreted by the port's data type (number, bool, `[x, y, z]` array, string). Ignored when the port is connected. |

**`Connection`**: a directed edge.

| Field                    | Type         | Meaning                                  |
|--------------------------|--------------|------------------------------------------|
| `from_node`, `from_port` | `u32`, `u32` | Source node and its **output** port.     |
| `to_node`, `to_port`     | `u32`, `u32` | Destination node and its **input** port. |

**`GraphScope`** (`id`, `name`, `parent`) is a nestable editor group. It is not consumed by the compiler.

`scopes` (and `NodeInstance::scope`, `name`) are editor-level grouping. The compiler ignores them.

**Ordering contract:** the compiler visits `graph.nodes` in the order given. A node's upstream nodes must appear before
it. The compiler does not sort the graph (see section 4).

## 3. Architecture

