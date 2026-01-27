use crate::core::domains::modeling::prelude::MeshSnapshot;
use crate::core::domains::modeling::prelude::{OpCtx, Selection};
use crate::core::domains::modeling::preview::{PreviewMode, PreviewResult};
use serde::{Deserialize, Serialize};

pub trait OpParams: Serialize + for<'de> Deserialize<'de> + Send + Sync {}

/// Operation trait with preview support
pub trait Op: Send + Sync {
    fn name(&self) -> &'static str;

    /// Execute operation in commit mode
    fn execute(
        &self,
        ctx: &mut OpCtx,
        sel: &Selection,
        params_json: &str,
    ) -> Result<MeshSnapshot, String>;

    /// Execute with preview mode support (default delegates to execute)
    fn execute_preview(
        &self,
        ctx: &mut OpCtx,
        sel: &Selection,
        params_json: &str,
        mode: PreviewMode,
        seq: u32,
    ) -> Result<PreviewResult, String> {
        let snapshot = self.execute(ctx, sel, params_json)?;

        Ok(PreviewResult::from_snapshot(snapshot, seq, 0))
    }

    /// Check if operation supports optimized preview
    fn supports_preview(&self) -> bool {
        false
    }
}
