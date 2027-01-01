# What `artemis-core` Is Responsible For

`artemis-core` is the central engine responsible for interpreting all graph and other scene-related data received from
the Artemis client, compiling it to an executable internal representation and executing it.

This includes managing all scene resources created the engine's subsystems and manipulating them as the graph changes,
and coordinating the results consumed by the renderer.

# Core Subsystems

`artemis-core` is organized into interconnected subsystems that collectively implement the engine's computational,
scene, and rendering functionality. Each subsystem encapsulates a particular area of engine responsibility while
exposing the interfaces required by other subsystems.

The principal subsystems are:

[Graph Compilation and Intermediate Representation](graph-compilation-n-ir.md)

# What `artemis-core` Deliberately Does Not Handle

`artemis-core` focuses on engine-level computation, geometry, scene management, and rendering. Responsibilities
belonging to the surrounding application and platform are handled by separate subsystems of the Spixord ecosystem.

These boundaries can be grouped into three areas:

## 1. Application Layer

Responsibilities associated with the user-facing editor belong to the Artemis Web Editor.

| Responsibility                                                 | Owned by   |
|----------------------------------------------------------------|------------|
| Editor interface, panels, menus, gizmos and node-graph widgets | Web Editor |
| Workspace and layout management                                | Web Editor |
| User input, interaction handling, and UI state                 | Web Editor |

## 2. Platform Layer

Account management, persistence, and cloud-based application services belong to Spixord's platform infrastructure.

| Responsibility                                        | Owned by        |
|-------------------------------------------------------|-----------------|
| Authentication, accounts, and organization membership | Spixord backend |
| Editor APIs and database persistence                  | Spixord backend |
| Cloud storage, billing, and collaboration services    | Spixord backend |
| Project management and cloud synchronization          | Spixord backend |

## 3. Integration and Extension Layer

Integrations with external software and higher-level product workflows are handled outside Core through dedicated
integration layers and extensions.

| Responsibility                                      | Owned by                           |
|-----------------------------------------------------|------------------------------------|
| External DCC application integrations               | Dedicated integration plugins      |
| Desktop services and local runtime communication    | Desktop and integration layers     |
| Filesystem interaction and external asset workflows | Application and integration layers |
| Product-specific workflows                          | Application layer and extensions   |