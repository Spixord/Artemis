# What `artemis-core` Is Responsible For

`artemis-core` is the central engine responsible for interpreting all graph and other scene-related data received from
the
Artemis client, compiling it to an executable internal representation and executing it.

This includes managing all scene resources created the engine's subsystems and manipulating them as the graph changes,
and coordinating the results consumed by the renderer.
