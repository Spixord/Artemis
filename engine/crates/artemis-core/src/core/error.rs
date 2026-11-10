use crate::core::nodes::render::error::RenderError;
use crate::core::nodes::render::states::shading::materialx::error::MaterialXError;
use crate::core::nodes::render::states::viewport::error::ViewportError;
use crate::core::runtime::graph::error::CompilerError;
use artemis_plugin_api::PluginError;
use artemis_shared::error::{ArtemisErrorCode, ArtemisErrorReport, ErrorContext, ErrorSeverity};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ArtemisError {
    #[error("plugin registry initialization failed: {0}")]
    PluginRegistryInitialization(#[source] PluginError),

    #[error("GPU initialization failed: {0}")]
    GpuInitialization(#[source] RenderError),

    #[error("unknown opcode {0}")]
    UnknownOpcode(u32),

    #[error("opcode {opcode} registered by both {plugin_a} and {plugin_b}")]
    OpcodeCollision {
        opcode: u32,
        plugin_a: &'static str,
        plugin_b: &'static str,
    },

    #[error(
        "node evaluation failed \
         (opcode={opcode}, node={node_id}, plugin={plugin}): {source}"
    )]
    NodeEval {
        opcode: u32,
        node_id: u32,
        plugin: &'static str,

        #[source]
        source: PluginError,
    },

    #[error(
        "plugin produced invalid output \
         (opcode={opcode}, node={node_id}, plugin={plugin}): {detail}"
    )]
    PluginInvalidOutput {
        opcode: u32,
        node_id: u32,
        plugin: &'static str,
        detail: String,
    },

    #[error("plugin registration failed for {id}: {source}")]
    PluginRegistration {
        id: &'static str,

        #[source]
        source: PluginError,
    },

    #[error(transparent)]
    Compiler(#[from] CompilerError),

    #[error("No compiled tape is available")]
    NoCompiledTape,

    #[error("render operation failed: {0}")]
    RenderOperation(#[from] RenderError),

    #[error("invalid runtime argument: {0}")]
    InvalidArgument(String),

    #[error("internal engine error: {0}")]
    Internal(String),
}

impl ArtemisError {
    pub fn code(&self) -> ArtemisErrorCode {
        match self {
            Self::PluginRegistryInitialization(_) => {
                ArtemisErrorCode::PluginRegistryInitializationFailed
            }
            Self::GpuInitialization(_) => ArtemisErrorCode::GpuInitializationFailed,
            Self::UnknownOpcode(_) => ArtemisErrorCode::UnknownOpcode,
            Self::OpcodeCollision { .. } => ArtemisErrorCode::OpcodeCollision,
            Self::PluginRegistration { .. } => ArtemisErrorCode::PluginRegistrationFailed,
            Self::NodeEval { .. } => ArtemisErrorCode::PluginEvaluationFailed,
            Self::PluginInvalidOutput { .. } => ArtemisErrorCode::PluginInvalidOutput,
            Self::Compiler(_) => ArtemisErrorCode::InvalidWasmArgument,
            Self::NoCompiledTape => ArtemisErrorCode::InternalError,
            Self::RenderOperation(error) => render_error_code(error),
            Self::InvalidArgument(_) => ArtemisErrorCode::InvalidWasmArgument,
            Self::Internal(_) => ArtemisErrorCode::InternalError,
        }
    }

    pub fn report(&self) -> ArtemisErrorReport {
        let mut context = ErrorContext::default();

        let (severity, message, retryable) = match self {
            Self::PluginRegistryInitialization(_) => {
                context.subsystem = Some("plugin-registry".into());
                context.operation = Some("initialize".into());

                (
                    ErrorSeverity::Fatal,
                    "The plugin system could not be initialized.".into(),
                    false,
                )
            }

            Self::GpuInitialization(error) => {
                context.subsystem = Some("render".into());
                context.operation = Some("initialize".into());
                add_detail(&mut context, "cause", error);

                (
                    ErrorSeverity::Fatal,
                    "The 3D engine could not initialize the GPU.".into(),
                    false,
                )
            }

            Self::UnknownOpcode(opcode) => {
                context.subsystem = Some("plugin-registry".into());
                context.operation = Some("resolve-opcode".into());
                context.opcode = Some(*opcode);

                (
                    ErrorSeverity::Error,
                    "A node operation could not be executed because its opcode is unavailable."
                        .into(),
                    false,
                )
            }

            Self::OpcodeCollision {
                opcode,
                plugin_a,
                plugin_b,
            } => {
                context.subsystem = Some("plugin-registry".into());
                context.operation = Some("register-opcode".into());
                context.opcode = Some(*opcode);
                context.plugin_id = Some((*plugin_a).into());

                add_detail(&mut context, "conflicting_plugin", plugin_b);

                (
                    ErrorSeverity::Fatal,
                    "The plugin registry contains conflicting node opcodes.".into(),
                    false,
                )
            }

            Self::PluginRegistration { id, source } => {
                context.subsystem = Some("plugin-registry".into());
                context.operation = Some("register".into());
                context.plugin_id = Some((*id).into());
                add_detail(&mut context, "cause", source);

                (
                    ErrorSeverity::Error,
                    "A plugin could not be registered.".into(),
                    false,
                )
            }

            Self::NodeEval {
                opcode,
                node_id,
                plugin,
                source,
            } => {
                context.subsystem = Some("plugin".into());
                context.operation = Some("evaluate".into());
                context.plugin_id = Some((*plugin).into());
                context.node_id = Some(*node_id);
                context.opcode = Some(*opcode);
                add_detail(&mut context, "cause", source);

                (
                    ErrorSeverity::Error,
                    "A plugin node failed during evaluation.".into(),
                    false,
                )
            }

            Self::PluginInvalidOutput {
                opcode,
                node_id,
                plugin,
                detail,
            } => {
                context.subsystem = Some("plugin".into());
                context.operation = Some("validate-output".into());
                context.plugin_id = Some((*plugin).into());
                context.node_id = Some(*node_id);
                context.opcode = Some(*opcode);
                add_detail(&mut context, "reason", detail);

                (
                    ErrorSeverity::Error,
                    "A plugin produced invalid runtime data.".into(),
                    false,
                )
            }

            Self::Compiler(error) => {
                context.subsystem = Some("graph".into());
                context.operation = Some("compile".into());
                add_detail(&mut context, "cause", error);

                (
                    ErrorSeverity::Error,
                    "The graph could not be compiled.".into(),
                    false,
                )
            }

            Self::NoCompiledTape => {
                context.subsystem = Some("runtime".into());
                context.operation = Some("run-tape".into());

                (
                    ErrorSeverity::Error,
                    "No compiled graph is available to execute.".into(),
                    false,
                )
            }

            Self::RenderOperation(error) => render_error_report(error, &mut context),

            Self::InvalidArgument(detail) => {
                context.subsystem = Some("wasm".into());
                context.operation = Some("validate-argument".into());
                add_detail(&mut context, "reason", detail);

                (
                    ErrorSeverity::Error,
                    "The engine received an invalid argument.".into(),
                    false,
                )
            }

            Self::Internal(detail) => {
                context.subsystem = Some("core".into());
                add_detail(&mut context, "reason", detail);

                (
                    ErrorSeverity::Fatal,
                    "An unexpected engine error occurred.".into(),
                    false,
                )
            }
        };

        ArtemisErrorReport {
            code: self.code(),
            severity,
            message,
            retryable,
            context,
        }
    }
}

fn add_detail(context: &mut ErrorContext, key: &str, value: impl std::fmt::Display) {
    context.details.insert(key.to_string(), value.to_string());
}

fn render_error_code(error: &RenderError) -> ArtemisErrorCode {
    match error {
        RenderError::RenderStateUnavailable => ArtemisErrorCode::RenderStateUnavailable,

        RenderError::GpuOperation(_) => ArtemisErrorCode::GpuOperationFailed,

        RenderError::Pipeline(_) => ArtemisErrorCode::RenderPipelineFailed,

        RenderError::Geometry(_) => ArtemisErrorCode::RenderOperationFailed,

        RenderError::Shading(_) => ArtemisErrorCode::RenderOperationFailed,

        RenderError::Debug(_) => ArtemisErrorCode::RenderOperationFailed,

        RenderError::Overlay(_) => ArtemisErrorCode::RenderOperationFailed,

        RenderError::Scene(_) => ArtemisErrorCode::RenderOperationFailed,

        RenderError::ShadingResourceUnavailable(_) => ArtemisErrorCode::GpuResourceInvalid,

        RenderError::InvalidSceneBatchRange { .. } => ArtemisErrorCode::RenderOperationFailed,

        RenderError::Viewport(error) => viewport_error_code(error),

        RenderError::MaterialX(error) => materialx_error_code(error),
    }
}

fn viewport_error_code(error: &ViewportError) -> ArtemisErrorCode {
    match error {
        ViewportError::NotFound(_) => ArtemisErrorCode::ResourceNotFound,

        ViewportError::GridPipelineUnavailable => ArtemisErrorCode::RenderPipelineFailed,

        ViewportError::CameraBindGroupUnavailable
        | ViewportError::CanvasContextUnavailable
        | ViewportError::SwapchainFormatUnavailable
        | ViewportError::MsaaColorViewUnavailable
        | ViewportError::MsaaDepthViewUnavailable
        | ViewportError::DepthViewUnavailable => ArtemisErrorCode::GpuResourceInvalid,

        ViewportError::Camera(_)
        | ViewportError::Canvas(_)
        | ViewportError::Grid(_)
        | ViewportError::Outline(_) => ArtemisErrorCode::RenderOperationFailed,
    }
}

fn materialx_error_code(error: &MaterialXError) -> ArtemisErrorCode {
    match error {
        MaterialXError::ProgramMissing | MaterialXError::NotFound { .. } => {
            ArtemisErrorCode::ResourceNotFound
        }

        MaterialXError::ResourceTypeMismatch { .. }
        | MaterialXError::BufferWriteOutOfBounds { .. } => ArtemisErrorCode::GpuResourceInvalid,

        MaterialXError::GpuOperation(_) => ArtemisErrorCode::GpuOperationFailed,

        MaterialXError::WGSLInvalid(_)
        | MaterialXError::ManifestInvalid(_)
        | MaterialXError::DuplicateBinding(_)
        | MaterialXError::DuplicateParameter(_)
        | MaterialXError::UnsupportedParameter(_)
        | MaterialXError::InvalidBindingGroup(_)
        | MaterialXError::InvalidLayout(_) => ArtemisErrorCode::MaterialShaderFailed,

        MaterialXError::ParameterSizeMismatch { .. }
        | MaterialXError::TextureDimensionMismatch { .. } => {
            ArtemisErrorCode::MaterialOperationFailed
        }
    }
}

fn render_error_report(
    error: &RenderError,
    context: &mut ErrorContext,
) -> (ErrorSeverity, String, bool) {
    context.subsystem = Some("render".into());

    match error {
        RenderError::RenderStateUnavailable => {
            context.operation = Some("check-context".into());

            (
                ErrorSeverity::Fatal,
                "The 3D engine is not ready.".into(),
                false,
            )
        }

        RenderError::GpuOperation(detail) => {
            context.operation = Some("gpu-operation".into());
            add_detail(context, "cause", detail);

            (
                ErrorSeverity::Error,
                "A GPU operation failed.".into(),
                false,
            )
        }

        RenderError::Pipeline(detail) => {
            context.operation = Some("render-pipeline".into());
            add_detail(context, "cause", detail);

            (
                ErrorSeverity::Error,
                "The render pipeline could not be created or updated.".into(),
                false,
            )
        }

        RenderError::Geometry(error) => {
            context.operation = Some("geometry".into());
            add_detail(context, "cause", error);

            (
                ErrorSeverity::Error,
                "A graphics geometry operation failed.".into(),
                true,
            )
        }

        RenderError::Shading(error) => nested_render_error_report(
            context,
            "shading",
            "shading-operation",
            "A shading operation failed.",
            error,
        ),

        RenderError::Debug(error) => nested_render_error_report(
            context,
            "debug",
            "debug-operation",
            "A debug rendering operation failed.",
            error,
        ),

        RenderError::Overlay(error) => nested_render_error_report(
            context,
            "overlay",
            "overlay-operation",
            "An overlay operation failed.",
            error,
        ),

        RenderError::Scene(error) => nested_render_error_report(
            context,
            "scene",
            "scene-operation",
            "A scene operation failed.",
            error,
        ),

        RenderError::ShadingResourceUnavailable(resource) => {
            context.subsystem = Some("shading".into());
            context.operation = Some("resolve-resource".into());
            add_detail(context, "resource", resource);

            (
                ErrorSeverity::Error,
                "A required shading resource is unavailable.".into(),
                false,
            )
        }

        RenderError::InvalidSceneBatchRange {
            first_instance,
            instance_count,
            object_count,
        } => {
            context.subsystem = Some("render".into());
            context.operation = Some("validate-scene-batch".into());

            add_detail(context, "first_instance", first_instance);
            add_detail(context, "instance_count", instance_count);
            add_detail(context, "object_count", object_count);

            (
                ErrorSeverity::Error,
                "A scene draw batch references an invalid object range.".into(),
                false,
            )
        }

        RenderError::Viewport(error) => viewport_error_report(error, context),

        RenderError::MaterialX(error) => materialx_error_report(error, context),
    }
}

fn viewport_error_report(
    error: &ViewportError,
    context: &mut ErrorContext,
) -> (ErrorSeverity, String, bool) {
    context.subsystem = Some("viewport".into());

    match error {
        ViewportError::NotFound(viewport_id) => {
            context.operation = Some("resolve-viewport".into());
            add_detail(context, "viewport_id", viewport_id);

            (
                ErrorSeverity::Error,
                "The requested viewport could not be found.".into(),
                false,
            )
        }

        ViewportError::Camera(detail) => {
            context.operation = Some("camera".into());
            add_detail(context, "cause", detail);

            (
                ErrorSeverity::Error,
                "A viewport camera operation failed.".into(),
                false,
            )
        }

        ViewportError::Canvas(detail) => {
            context.operation = Some("canvas".into());
            add_detail(context, "cause", detail);

            (
                ErrorSeverity::Error,
                "A viewport canvas operation failed.".into(),
                false,
            )
        }

        ViewportError::Grid(detail) => {
            context.operation = Some("grid".into());
            add_detail(context, "cause", detail);

            (
                ErrorSeverity::Error,
                "A viewport grid operation failed.".into(),
                false,
            )
        }

        ViewportError::Outline(detail) => {
            context.operation = Some("outline".into());
            add_detail(context, "cause", detail);

            (
                ErrorSeverity::Error,
                "A viewport grid operation failed.".into(),
                false,
            )
        }

        ViewportError::CameraBindGroupUnavailable => {
            context.operation = Some("camera-bind-group".into());

            (
                ErrorSeverity::Error,
                "The viewport camera bind group is unavailable.".into(),
                false,
            )
        }

        ViewportError::GridPipelineUnavailable => {
            context.operation = Some("grid-pipeline".into());

            (
                ErrorSeverity::Error,
                "The viewport grid pipeline is unavailable.".into(),
                false,
            )
        }

        ViewportError::CanvasContextUnavailable => {
            context.operation = Some("canvas-context".into());

            (
                ErrorSeverity::Error,
                "The viewport canvas context is unavailable.".into(),
                false,
            )
        }

        ViewportError::SwapchainFormatUnavailable => {
            context.operation = Some("swapchain-format".into());

            (
                ErrorSeverity::Error,
                "The viewport swapchain format is unavailable.".into(),
                false,
            )
        }

        ViewportError::MsaaColorViewUnavailable => {
            context.operation = Some("msaa-color-view".into());

            (
                ErrorSeverity::Error,
                "The viewport MSAA color view is unavailable.".into(),
                false,
            )
        }

        ViewportError::MsaaDepthViewUnavailable => {
            context.operation = Some("msaa-depth-view".into());

            (
                ErrorSeverity::Error,
                "The viewport MSAA depth view is unavailable.".into(),
                false,
            )
        }

        ViewportError::DepthViewUnavailable => {
            context.operation = Some("depth-view".into());

            (
                ErrorSeverity::Error,
                "The viewport depth view is unavailable.".into(),
                false,
            )
        }
    }
}

fn materialx_error_report(
    error: &MaterialXError,
    context: &mut ErrorContext,
) -> (ErrorSeverity, String, bool) {
    context.subsystem = Some("materialx".into());

    match error {
        MaterialXError::ProgramMissing => {
            context.operation = Some("resolve-program".into());

            (
                ErrorSeverity::Error,
                "The MaterialX program could not be found.".into(),
                false,
            )
        }

        MaterialXError::NotFound { r#type, name } => {
            context.operation = Some("resolve-resource".into());
            add_detail(context, "resource_type", r#type);
            add_detail(context, "name", name);

            (
                ErrorSeverity::Error,
                "A requested MaterialX item could not be found.".into(),
                false,
            )
        }

        MaterialXError::ResourceTypeMismatch { name, expected } => {
            context.operation = Some("validate-resource-type".into());
            add_detail(context, "name", name);
            add_detail(context, "expected", expected);

            (
                ErrorSeverity::Error,
                "A MaterialX resource has an unexpected type.".into(),
                false,
            )
        }

        MaterialXError::BufferWriteOutOfBounds {
            name,
            buffer_size,
            write_size,
        } => {
            context.operation = Some("write-buffer".into());
            add_detail(context, "name", name);
            add_detail(context, "buffer_size_bytes", buffer_size);
            add_detail(context, "write_size_bytes", write_size);

            (
                ErrorSeverity::Error,
                "A MaterialX buffer write exceeds its capacity.".into(),
                false,
            )
        }

        MaterialXError::WGSLInvalid(detail) => {
            context.operation = Some("validate-shader".into());
            add_detail(context, "reason", detail);

            (
                ErrorSeverity::Error,
                "The MaterialX shader is invalid.".into(),
                false,
            )
        }

        MaterialXError::ManifestInvalid(detail) => {
            context.operation = Some("validate-manifest".into());
            add_detail(context, "reason", detail);

            (
                ErrorSeverity::Error,
                "The MaterialX manifest is invalid.".into(),
                false,
            )
        }

        MaterialXError::DuplicateBinding(binding) => {
            context.operation = Some("validate-bindings".into());
            add_detail(context, "binding", binding);

            (
                ErrorSeverity::Error,
                "The MaterialX manifest contains a duplicate binding.".into(),
                false,
            )
        }

        MaterialXError::DuplicateParameter(parameter) => {
            context.operation = Some("validate-parameters".into());
            add_detail(context, "parameter", parameter);

            (
                ErrorSeverity::Error,
                "The MaterialX material contains a duplicate parameter.".into(),
                false,
            )
        }

        MaterialXError::UnsupportedParameter(parameter_type) => {
            context.operation = Some("validate-parameters".into());
            add_detail(context, "parameter_type", parameter_type);

            (
                ErrorSeverity::Error,
                "The MaterialX material contains an unsupported parameter type.".into(),
                false,
            )
        }

        MaterialXError::ParameterSizeMismatch {
            name,
            expected,
            actual,
        } => {
            context.operation = Some("update-parameter".into());
            add_detail(context, "parameter", name);
            add_detail(context, "expected_bytes", expected);
            add_detail(context, "actual_bytes", actual);

            (
                ErrorSeverity::Error,
                "The MaterialX parameter data has an incorrect size.".into(),
                false,
            )
        }

        MaterialXError::TextureDimensionMismatch { expected, actual } => {
            context.operation = Some("upload-texture".into());
            add_detail(context, "expected", expected);
            add_detail(context, "actual", actual);

            (
                ErrorSeverity::Error,
                "The MaterialX texture data does not match the requested dimensions.".into(),
                false,
            )
        }

        MaterialXError::InvalidBindingGroup(detail) => {
            context.operation = Some("validate-binding-groups".into());
            add_detail(context, "reason", detail);

            (
                ErrorSeverity::Error,
                "The MaterialX manifest uses an unsupported binding group.".into(),
                false,
            )
        }

        MaterialXError::InvalidLayout(detail) => {
            context.operation = Some("validate-layout".into());
            add_detail(context, "reason", detail);

            (
                ErrorSeverity::Error,
                "The MaterialX resource layout is inconsistent.".into(),
                false,
            )
        }

        MaterialXError::GpuOperation(detail) => {
            context.operation = Some("gpu-operation".into());
            add_detail(context, "cause", detail);

            (
                ErrorSeverity::Error,
                "A GPU operation failed while processing a MaterialX resource.".into(),
                false,
            )
        }
    }
}

fn nested_render_error_report(
    context: &mut ErrorContext,
    subsystem: &str,
    operation: &str,
    message: &str,
    cause: impl std::fmt::Display,
) -> (ErrorSeverity, String, bool) {
    context.subsystem = Some(subsystem.into());
    context.operation = Some(operation.into());
    add_detail(context, "cause", cause);

    (ErrorSeverity::Error, message.into(), false)
}
