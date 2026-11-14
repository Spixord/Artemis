import { PersistedSceneDocument } from '@core/domains/node-graph/types/node-graph.types';

it('should recreate the global Geometry graph after importing an empty document', () => {
    const document: PersistedSceneDocument = {
        schema_version: 1,
        scene_uuid: 'test-scene',
        objects: [],
        graphs: [],
    };

    service.importGraphDocument(document);

    const graph = service.getGraphForObject('Geometry', service.GLOBAL_GEOMETRY_ID);

    expect(graph).toBeDefined();
    expect(graph?.nodes.size).toBe(0);
    expect(graph?.connections.size).toBe(0);
    expect(graph?.parentGraphId).toBeNull();
});
