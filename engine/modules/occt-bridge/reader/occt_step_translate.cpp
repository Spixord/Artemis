#include "occt_step_reader.h"

#include <BinXCAFDrivers.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <PCDM_StoreStatus.hxx>
#include <Standard_Failure.hxx>
#include <TCollection_ExtendedString.hxx>
#include <TDocStd_Document.hxx>
#include <XCAFApp_Application.hxx>

#include <cstdio>

int main(int argc, char** argv) {
    if (argc != 3) {
        std::fprintf(stderr, "usage: occt-step-translate <in.step> <out.xbf>\n");
        return 2;
    }

    try {
        Handle(XCAFApp_Application) app = XCAFApp_Application::GetApplication();
        BinXCAFDrivers::DefineFormat(app);

        Handle(TDocStd_Document) doc;
        app->NewDocument("BinXCAF", doc);

        STEPCAFControl_Reader reader;
        configure_step_reader(reader);

        if (reader.ReadFile(argv[1]) != IFSelect_RetDone) {
            std::fprintf(stderr, "STEP read failed\n");
            return 3;
        }
        if (!reader.Transfer(doc)) {
            std::fprintf(stderr, "STEP XDE transfer failed\n");
            return 4;
        }
        if (app->SaveAs(doc, TCollection_ExtendedString(argv[2], true)) != PCDM_SS_OK) {
            std::fprintf(stderr, "BinXCAF save failed\n");
            return 5;
        }
        app->Close(doc);
        return 0;
    } catch (const Standard_Failure& e) {
        std::fprintf(stderr, "OCCT failure: %s\n", e.what() ? e.what() : "unknown");
        return 1;
    }
}