export interface SerializationContext {
  scene: any;
  objects: any[];
  materials: any[];
  textures: any[];
  nodeIndexMap: Map<string, number>;
  materialIndexMap: Map<string, number>;
  textureIndexMap: Map<string, number>;
  gltf?: any;
  currentExporter?: any;
}

export interface DeserializationContext {
  gltf: any;
  nodeMap: Map<number, any>;
  materialMap: Map<number, any>;
  textureMap: Map<number, any>;
}

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ExtensionSchema {
  type: 'object';
  properties: { [key: string]: any };
  required?: string[];
  additionalProperties?: boolean;
}

/**
 * Abstract base class for all glTF extensions
 * Follows glTF 2.0 extension specification patterns
 */
export abstract class BaseExtension {
  /** Extension name (e.g., 'EDITOR_metadata') */
  abstract readonly name: string;

  /** Extension version (semantic versioning) */
  abstract readonly version: string;

  /** Whether this extension is required for proper loading */
  abstract readonly required: boolean;

  /**
   * Serialize extension data from Three.js scene to JSON
   * @param context Serialization context with scene data
   * @returns Extension data object
   */
  abstract serialize(context: SerializationContext): any;

  /**
   * Deserialize extension data from JSON back to Three.js scene
   * @param data Extension data from JSON
   * @param context Deserialization context
   */
  abstract deserialize(data: any, context: DeserializationContext): void;

  /**
   * Validate extension data structure
   * @param data Extension data to validate
   * @returns Validation result with errors and warnings
   */
  abstract validate(data: any): ValidationResult;

  /**
   * Get JSON schema for extension data validation
   * @returns JSON schema object
   */
  abstract getSchema(): ExtensionSchema;

  /**
   * Get extension specification URL (optional)
   * Used for documentation and reference
   */
  getSpecificationUrl(): string | null {
    return null;
  }

  /**
   * Check if extension is compatible with glTF version
   * @param gltfVersion glTF version string
   * @returns true if compatible
   */
  isCompatibleWith(gltfVersion: string): boolean {
    return gltfVersion.startsWith('2.');
  }

  /**
   * Get extension vendor prefix
   * Following glTF convention: KHR_, EXT_, vendor_
   */
  getVendorPrefix(): string {
    const parts = this.name.split('_');
    return parts.length > 1 ? parts[0] : 'CUSTOM';
  }

  /**
   * Utility method to create validation result
   */
  protected createValidationResult(
    errors: string[] = [],
    warnings: string[] = [],
  ): ValidationResult {
    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Utility method to validate required fields
   */
  protected validateRequiredFields(
    data: any,
    requiredFields: string[],
  ): string[] {
    const errors: string[] = [];

    if (!data || typeof data !== 'object') {
      errors.push('Extension data must be an object');
      return errors;
    }

    for (const field of requiredFields) {
      if (
        !(field in data) ||
        data[field] === undefined ||
        data[field] === null
      ) {
        errors.push(`Missing required field: ${field}`);
      }
    }

    return errors;
  }

  /**
   * Utility method to validate field types
   */
  protected validateFieldTypes(
    data: any,
    fieldTypes: { [field: string]: string },
  ): string[] {
    const errors: string[] = [];

    for (const [field, expectedType] of Object.entries(fieldTypes)) {
      if (field in data) {
        const actualType = Array.isArray(data[field])
          ? 'array'
          : typeof data[field];
        if (actualType !== expectedType) {
          errors.push(
            `Field '${field}' should be ${expectedType}, got ${actualType}`,
          );
        }
      }
    }

    return errors;
  }

  /**
   * Utility method to create ISO timestamp
   */
  protected createTimestamp(): string {
    return new Date().toISOString();
  }

  /**
   * Utility method to validate ISO timestamp
   */
  protected validateTimestamp(timestamp: string): boolean {
    if (typeof timestamp !== 'string') return false;
    const date = new Date(timestamp);
    return !isNaN(date.getTime()) && timestamp === date.toISOString();
  }
}

/**
 * Extension registry for managing available extensions
 */
export class ExtensionRegistry {
  private static extensions = new Map<string, new() => BaseExtension>();

  /**
   * Register an extension
   */
  static register(extensionClass: new() => BaseExtension): void {
    const instance = new (extensionClass as any)();
    this.extensions.set(instance.name, extensionClass);
  }

  /**
   * Get extension class by name
   */
  static get(name: string): (new() => BaseExtension) | undefined {
    return this.extensions.get(name);
  }

  /**
   * Get all registered extensions
   */
  static getAll(): Array<new() => BaseExtension> {
    return Array.from(this.extensions.values());
  }

  /**
   * Check if extension is registered
   */
  static isRegistered(name: string): boolean {
    return this.extensions.has(name);
  }

  /**
   * Get extensions by vendor prefix
   */
  static getByVendor(prefix: string): Array<new() => BaseExtension> {
    return this.getAll().filter((ExtensionClass) => {
      const instance = new (ExtensionClass as any)();
      return instance.getVendorPrefix() === prefix;
    });
  }

  /**
   * Clear all registered extensions (mainly for testing)
   */
  static clear(): void {
    this.extensions.clear();
  }
}
