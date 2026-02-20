[INTENT]: {

    PROBLEM: Trace Parsing System Failure
    EXPECT: Start generating a detailed diagnostic report in Flow folder.

}

[PLAN]: {

    phase1. Write detailed report to Just play/Flow/..ExecutionFlow/Trace_Diagnosis.md

}

[DETAIL]: {

    [PHASE1]: {
        TODO: Create report file
        USE: write_to_file
        EXPECT: Detailed explanation of why trace fails in Flow vs working well in Beta.
    }

}
