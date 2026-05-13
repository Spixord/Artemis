use serde::{Deserialize, Serialize};

macro_rules! handle_type {
    ($name:ident) => {
        #[repr(transparent)]
        #[derive(
            Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
        )]
        pub struct $name(pub u64);

        impl $name {
            pub const fn new(value: u64) -> Self {
                Self(value)
            }
        }

        impl From<u64> for $name {
            fn from(value: u64) -> Self {
                Self(value)
            }
        }

        impl From<$name> for u64 {
            fn from(value: $name) -> Self {
                value.0
            }
        }
    };
}

handle_type!(MeshHandle);
handle_type!(ObjectHandle);
handle_type!(SceneHandle);
handle_type!(PackageHandle);
