#pragma once
#include <STEPCAFControl_Reader.hxx>

inline void configure_step_reader(STEPCAFControl_Reader& reader) {
    reader.SetColorMode(true);
    reader.SetNameMode(true);
    reader.SetLayerMode(true);
    reader.SetPropsMode(true);
    reader.SetMetaMode(false);
    reader.SetGDTMode(false);
    reader.SetMatMode(false);
    reader.SetViewMode(false);
    reader.SetProductMetaMode(false);
    reader.SetSHUOMode(false);
}