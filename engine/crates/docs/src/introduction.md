# Artemis Engine

Artemis Engine is the underlying 3D engine powering Artemis, Spixord's procedural 3D authoring platform. It provides the
computational and rendering infrastructure for procedural graph execution, geometry processing, modeling, scene
management, and extensibility.

The engine is implemented in Rust and organized as a modular Cargo workspace. Its functionality is distributed across
multiple crates, each with defined responsibilities and interfaces. Together, these crates form the engine's core
systems, runtime infrastructure, shared abstractions, and plugin ecosystem.

# Documentation Scope

This documentation covers the architecture, implementation, interfaces, and development of the entire Artemis Engine
workspace.

It is organized into the following areas:

- **Architecture:** Explains the overall engine architecture, workspace organization, crate relationships, subsystem
  boundaries, execution flows, and architectural decisions.
- **Crate Documentation:** Describes the responsibilities, internal organization, public interfaces, and implementation
  of individual engine crates.
- **Guides:** Provides practical instructions for extending the engine, developing plugins, implementing operations, and
  working with engine infrastructure.
- **API Reference:** Documents the Rust interfaces, types, traits, functions, and other public API elements across the
  workspace.

# Workspace

The engine is organized into several crates:

- **artemis-core:** Contains the foundational engine systems, including graph compilation, execution, geometry,
  modeling, scene management, rendering, etc.
- **artemis-runtime:** Serves as the engine's application-facing integration and composition layer. It brings together
  the underlying engine crates, exposes client-facing APIs through WebAssembly bindings, registers built-in runtime
  plugins, and orchestrates engine initialization.
- **artemis-shared:** Contains shared types and abstractions used across engine crates.
- **artemis-plugin-api:** Defines the interfaces and contracts for extending the engine through plugins.
- **artemis-plugin-cad:** Provides CAD-related plugin functionality.
- **artemis-plugin-gltf:** Provides glTF-related plugin functionality.

The workspace also includes supporting development and build tooling.

# Intended Audience

This documentation is intended for developers working on Artemis Engine, contributors implementing new engine
capabilities, plugin developers, and engineers integrating the engine into application environments.

Readers are expected to have a basic understanding of Rust and 3D graphics or procedural systems. Familiarity with
WebAssembly, GPU programming, and WebGPU is useful for understanding the engine's implementation.

# Getting Started

Begin with the [Architecture Overview](architecture/overview.md) to understand the engine's organization and major
architectural components.

Continue with the [Workspace Structure](architecture/workspace-structure.md) to understand how responsibilities are
distributed across crates.

For implementation details, refer to the documentation for the relevant crate or subsystem.
The [Rust API Reference](reference/rust-api.md) provides detailed documentation of the available interfaces.

