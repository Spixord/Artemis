use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Channel {
    Compiler,
    Vm,
    Pick,
    Selection,
    Mesh,
    Overlay,
    Gpu,
    // Arbitrary string channel for plugin/external use
    Custom(String),
}

/// Example: "box_pick_dispatched", "finish_box_pick", "selection_set"
pub type Stage = String;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", content = "value")]
pub enum DebugValue {
    Text(String),
    U32(u32),
    U32List(Vec<u32>),
    F32List(Vec<f32>),
    Rect([u32; 4]), // canvas-pixel [x0,y0,x1,y1]
    Flag { name: String, value: bool },
    Json(serde_json::Value), // escape hatch only
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DebugRecord {
    pub seq: u32,
    pub frame_index: u64,
    pub capture_id: u64,
    pub channel: Channel,
    pub stage: Stage,
    pub value: DebugValue,
}

/// One complete captured frame; all records from arm() to next arm().
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DebugFrame {
    pub frame_index: u64,
    pub records: Vec<DebugRecord>,
}

pub struct DebugRecorder {
    enabled: bool,
    frame_index: u64,
    next_capture_id: u64,
    seq: u32,
    pending: Vec<DebugRecord>,
    history: VecDeque<DebugFrame>,
    history_cap: usize,
}

impl Default for DebugRecorder {
    fn default() -> Self {
        Self {
            enabled: false,
            frame_index: 0,
            next_capture_id: 1,
            seq: 0,
            pending: Vec::new(),
            history: VecDeque::new(),
            history_cap: 8,
        }
    }
}

impl DebugRecorder {
    pub fn set_enabled(&mut self, v: bool) {
        self.enabled = v;
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled
    }

    /// Call this when starting an async operation (pick dispatch, readback, etc.)
    /// Returns a capture_id you pass along into the async closure so all
    pub fn begin_capture(&mut self) -> u64 {
        let id = self.next_capture_id;
        self.next_capture_id += 1;
        id
    }

    /// Call at the start of each tape execution (or render frame).
    /// Commits the previous pending records as a completed frame.
    pub fn begin_frame(&mut self) {
        if !self.enabled {
            return;
        }
        if !self.pending.is_empty() {
            let frame = DebugFrame {
                frame_index: self.frame_index,
                records: std::mem::take(&mut self.pending),
            };
            if self.history.len() >= self.history_cap {
                self.history.pop_front();
            }
            self.history.push_back(frame);
        }
        self.frame_index += 1;
        self.seq = 0;
    }

    /// The main recording call. Call this anywhere
    #[inline]
    pub fn record(
        &mut self,
        capture_id: u64,
        channel: Channel,
        stage: impl Into<Stage>,
        value: DebugValue,
    ) {
        if !self.enabled {
            return;
        }
        self.pending.push(DebugRecord {
            seq: self.seq,
            frame_index: self.frame_index,
            capture_id,
            channel,
            stage: stage.into(),
            value,
        });
        self.seq += 1;
    }

    /// Returns the most recently completed frame as JSON.
    pub fn last_frame_json(&self) -> String {
        match self.history.back() {
            Some(f) => serde_json::to_string(f).unwrap_or_default(),
            None => "null".to_string(),
        }
    }

    /// Returns all history frames as JSON array.
    pub fn all_frames_json(&self) -> String {
        let frames: Vec<&DebugFrame> = self.history.iter().collect();
        serde_json::to_string(&frames).unwrap_or_default()
    }

    /// Returns only pending (current incomplete frame) records as JSON.
    /// Useful for inspecting mid-frame async stages.
    pub fn pending_json(&self) -> String {
        serde_json::to_string(&self.pending).unwrap_or_default()
    }

    /// Flush pending into history immediately (e.g. after async pick resolves).
    pub fn flush(&mut self) {
        self.begin_frame();
    }

    pub fn clear(&mut self) {
        self.pending.clear();
        self.history.clear();
        self.seq = 0;
    }
}
