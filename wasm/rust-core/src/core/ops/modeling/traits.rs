use crate::core::ops::modeling::prelude::MeshSnapshot;
use crate::core::ops::modeling::prelude::{OpCtx, Selection};
use serde::{Deserialize, Serialize};

pub trait OpParams: Serialize + for<'de> Deserialize<'de> + Send + Sync {}

/// Caller is responsible for applying the snapshot atomically.
pub trait Op: Send + Sync {
    fn name(&self) -> &'static str;

    /// The implementor SHOULD NOT mutate ctx.mesh directly if the
    /// transaction/apply_snapshot pattern is used. Returning the snapshot
    /// allows atomic replacement and easier undo.
    fn execute(
        &self,
        ctx: &mut OpCtx,
        sel: &Selection,
        params_json: &str,
    ) -> Result<MeshSnapshot, String>;
}
