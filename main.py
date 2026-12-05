
# ==============================================================================
# CAVA+ — HOSPITAL READMISSION PREDICTION API
# FastAPI backend with TiDB Cloud persistence and multiple patient visits
# ==============================================================================

import os
import logging
from pathlib import Path
from typing import Optional, List, Dict, Any

import joblib
import numpy as np
import pandas as pd
import pymysql

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from database.database import (
    DatabaseConnectionError,
    close_connection_safely,
    get_db_connection,
    save_prediction,
    get_prediction_history,
    get_dashboard_summary,
    get_audit_summary,
    save_recommendation,
    get_patient_recommendations,
    save_patient,
    get_patient_by_id,
    get_patient_visits,
    get_all_saved_patients,
    patient_exists_in_db,
    get_next_generated_patient_id,
    get_next_encounter_id,
)


# ==============================================================================
# 1. APPLICATION SETUP
# ==============================================================================

logger = logging.getLogger("cava.api")

app = FastAPI(
    title="Cava+ Hospital Readmission Prediction API",
    description=(
        "Predict whether a hospitalized diabetic patient "
        "will be readmitted within 30 days of discharge."
    ),
    version="2.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)


@app.exception_handler(DatabaseConnectionError)
async def handle_db_connection_error(request: Request, exc: DatabaseConnectionError):
    logger.error("[Database Connection Error] %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "detail": "Database service is temporarily unavailable or timed out. Please try again shortly."
        },
    )


@app.exception_handler(pymysql.MySQLError)
async def handle_mysql_error(request: Request, exc: pymysql.MySQLError):
    err_code = exc.args[0] if getattr(exc, "args", None) else "unknown"
    logger.error(
        "[Database Driver Error] %s %s (%s code=%s)",
        request.method,
        request.url.path,
        type(exc).__name__,
        err_code,
    )
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "detail": "A temporary database error occurred. Please try again shortly."
        },
    )

origins = [
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "http://127.0.0.1:8000",
    "http://localhost:8000",
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "https://hospital-readmission-pred.onrender.com",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=(
        r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|"
        r"10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)"
        r"(:\d+)?$"
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


BASE_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = BASE_DIR / "frontend"

MODEL_FILE_PATH = str(BASE_DIR / "hospital_readmission_model.pkl")
DATASET_FILE_PATH = str(BASE_DIR / "diabetic_data.csv")


# Global model variables
model_pipeline = None
model_scaler = None
optimal_threshold = None
expected_features = None
encoded_feature_names = None
numerical_features = None
categorical_features = None
numerical_medians = None
best_model_name = None
target_mapping = None
target_definition = None
patient_dataset = None
_explainer_cache = None


def _build_explainer_cache():
    """Precomputes tree class-1 probability tables and feature-group mapping."""

    global _explainer_cache

    if model_pipeline is None:
        _explainer_cache = None
        return

    # Support both sklearn Pipeline (legacy) and direct estimator + encoded feature_names (current)
    if (
        hasattr(model_pipeline, "named_steps")
        and "preprocessor" in model_pipeline.named_steps
        and "classifier" in model_pipeline.named_steps
    ):
        preprocessor = model_pipeline.named_steps["preprocessor"]
        classifier = model_pipeline.named_steps["classifier"]
        if not hasattr(classifier, "estimators_"):
            _explainer_cache = None
            return

        feat_names = preprocessor.get_feature_names_out()
        sorted_expected = sorted(expected_features or [], key=len, reverse=True)
        transformed_to_orig = []

        for fname in feat_names:
            if fname.startswith("num__"):
                transformed_to_orig.append(fname[len("num__"):])
            elif fname.startswith("cat__"):
                rest = fname[len("cat__"):]
                matched = next(
                    (col for col in sorted_expected if rest.startswith(col + "_")),
                    rest
                )
                transformed_to_orig.append(matched)
            else:
                transformed_to_orig.append(fname)
    elif hasattr(model_pipeline, "estimators_") and encoded_feature_names:
        preprocessor = None
        classifier = model_pipeline
        num_set = set(numerical_features or [])
        sorted_cats = sorted(categorical_features or [], key=len, reverse=True)
        transformed_to_orig = []

        for fname in encoded_feature_names:
            if fname in num_set:
                transformed_to_orig.append(fname)
            else:
                matched = next(
                    (col for col in sorted_cats if fname.startswith(col + "_")),
                    fname
                )
                transformed_to_orig.append(matched)
    else:
        _explainer_cache = None
        return

    tree_probs = []
    tree_biases = []
    for est in classifier.estimators_:
        vals = est.tree_.value[:, 0, :]
        denom = np.where(vals.sum(axis=1) == 0, 1.0, vals.sum(axis=1))
        probs = vals[:, 1] / denom
        tree_probs.append(probs)
        tree_biases.append(float(probs[0]))

    _explainer_cache = {
        "preprocessor": preprocessor,
        "estimators": classifier.estimators_,
        "transformed_to_orig": transformed_to_orig,
        "tree_probs": tree_probs,
        "base_probability": float(np.mean(tree_biases))
    }


# ==============================================================================
# 2. LOAD MODEL AND DATASET
# ==============================================================================

def load_artifacts():
    """
    Loads the already-trained model and diabetic_data.csv.
    The model is not retrained inside this application.
    """

    global model_pipeline
    global model_scaler
    global optimal_threshold
    global expected_features
    global encoded_feature_names
    global numerical_features
    global categorical_features
    global numerical_medians
    global best_model_name
    global target_mapping
    global target_definition
    global patient_dataset

    if not os.path.exists(MODEL_FILE_PATH):
        raise FileNotFoundError(
            f"Trained model file not found: {MODEL_FILE_PATH}"
        )

    try:
        saved_package = joblib.load(MODEL_FILE_PATH)

        model_pipeline = saved_package["model"]
        model_scaler = saved_package.get("scaler")
        optimal_threshold = float(saved_package.get("threshold", 0.46))

        if "numerical_features" in saved_package and "categorical_features" in saved_package:
            numerical_features = list(saved_package["numerical_features"])
            categorical_features = list(saved_package["categorical_features"])
            expected_features = numerical_features + categorical_features
            encoded_feature_names = list(saved_package["feature_names"])
            raw_medians = saved_package.get("numerical_medians", {})
            numerical_medians = {k: float(v) for k, v in raw_medians.items()}
            best_model_name = saved_package.get("best_model_name")
            target_definition = saved_package.get("target_definition", "Any readmission")
        else:
            numerical_features = None
            categorical_features = None
            encoded_feature_names = None
            numerical_medians = None
            best_model_name = saved_package.get("best_model_name")
            target_definition = saved_package.get("target_definition")
            expected_features = list(saved_package["feature_columns"])

        target_mapping = saved_package.get(
            "target_mapping",
            {"NO": 0, ">30": 1, "<30": 1}
        )
        _build_explainer_cache()

    except Exception as e:
        raise RuntimeError(
            f"Failed to load model: {str(e)}"
        )

    if not os.path.exists(DATASET_FILE_PATH):
        raise FileNotFoundError(
            f"Dataset file not found: {DATASET_FILE_PATH}"
        )

    try:
        patient_dataset = pd.read_csv(DATASET_FILE_PATH)

    except Exception as e:
        raise RuntimeError(
            f"Failed to read dataset: {str(e)}"
        )


def prepare_model_input(selected_encounter: pd.Series) -> pd.DataFrame:
    """
    Prepares a single encounter's feature DataFrame matching the trained model's
    expected preprocessing and encoded columns.
    """
    if encoded_feature_names is not None:
        encoded_feature_set = set(encoded_feature_names)
        row_values: Dict[str, float] = {col: 0.0 for col in encoded_feature_names}

        for num_col in (numerical_features or []):
            raw_val = selected_encounter.get(num_col, np.nan)
            median_val = (numerical_medians or {}).get(num_col, 0.0)
            if raw_val is None or pd.isna(raw_val) or str(raw_val).strip() in ("", "?"):
                row_values[num_col] = float(median_val)
            else:
                try:
                    row_values[num_col] = float(raw_val)
                except (TypeError, ValueError):
                    row_values[num_col] = float(median_val)

        for cat_col in (categorical_features or []):
            raw_val = selected_encounter.get(cat_col, None)
            if raw_val is None or pd.isna(raw_val) or str(raw_val).strip() in ("", "?", "nan", "NaN", "None"):
                cat_val = "Unknown"
            else:
                cat_val = str(raw_val).strip()
            dummy_col = f"{cat_col}_{cat_val}"
            if dummy_col in encoded_feature_set:
                row_values[dummy_col] = 1.0

        encoded_df = pd.DataFrame([row_values], columns=encoded_feature_names, dtype=np.float32)
        if model_scaler is not None:
            scaled = model_scaler.transform(encoded_df).astype(np.float32)
            return pd.DataFrame(scaled, columns=encoded_feature_names, dtype=np.float32)
        return encoded_df

    # Legacy sklearn Pipeline fallback
    patient_feature_df = pd.DataFrame([selected_encounter[expected_features]])
    patient_feature_df = patient_feature_df.replace("?", np.nan)
    patient_feature_df = patient_feature_df.where(pd.notna(patient_feature_df), np.nan)
    for nominal_col in ["admission_type_id", "discharge_disposition_id", "admission_source_id"]:
        if nominal_col in patient_feature_df.columns:
            patient_feature_df[nominal_col] = patient_feature_df[nominal_col].astype(str)
    return patient_feature_df


# Load artifacts during startup
try:
    load_artifacts()

    print("SUCCESS: Model pipeline and dataset loaded.")
    print(f"Optimal Decision Threshold: {optimal_threshold}")
    print(
        f"Expected Input Features ({len(expected_features)}): "
        f"{expected_features[:5]}..."
    )

except Exception as startup_error:
    print(f"STARTUP WARNING: {startup_error}")


# ==============================================================================
# 3. REQUEST AND RESPONSE SCHEMAS
# ==============================================================================

class PatientPredictionRequest(BaseModel):
    """Patient ID and optional encounter ID for prediction."""

    patient_id: int = Field(
        ...,
        gt=0,
        description="Patient ID corresponding to patient_nbr",
        examples=[8222157]
    )

    encounter_id: Optional[int] = Field(
        None,
        gt=0,
        description="Optional encounter ID"
    )


class PatientInformation(BaseModel):
    """Patient demographic and hospital encounter information."""

    encounter_id: int
    gender: str
    age: str
    race: str
    time_in_hospital: int


class ReadmissionPrediction(BaseModel):
    """Readmission prediction details."""

    risk: str = Field(..., description="'High' or 'Low'")

    readmission_probability: float = Field(
        ...,
        description="Predicted probability of 30-day readmission"
    )

    threshold: float = Field(
        ...,
        description="Decision threshold used by the model"
    )


class PatientRecommendationRequest(BaseModel):
    """Clinical follow-up recommendation request."""

    patient_id: int = Field(
        ...,
        gt=0,
        description="Patient ID"
    )

    primary_recommendation: str = Field(
        ...,
        min_length=3,
        description="Required primary clinical recommendation"
    )

    additional_recommendation: Optional[str] = Field(
        None,
        description="Optional additional clinical instructions"
    )


class PatientPredictionResponse(BaseModel):
    """Complete patient prediction response."""

    patient_id: int
    patient_information: PatientInformation
    readmission_prediction: ReadmissionPrediction
    risk_explanation: Optional[dict] = None
    clinical_data: Optional[dict] = None
    patient_source: Optional[str] = None
    patient_name: Optional[str] = None


DIABETIC_MEDICATION_COLUMNS = [
    "metformin",
    "repaglinide",
    "nateglinide",
    "chlorpropamide",
    "glimepiride",
    "acetohexamide",
    "glipizide",
    "glyburide",
    "tolbutamide",
    "pioglitazone",
    "rosiglitazone",
    "acarbose",
    "miglitol",
    "troglitazone",
    "tolazamide",
    "examide",
    "citoglipton",
    "insulin",
    "glyburide-metformin",
    "glipizide-metformin",
    "glimepiride-pioglitazone",
    "metformin-rosiglitazone",
    "metformin-pioglitazone"
]


class NewPatientRequest(BaseModel):
    """New patient or new visit clinical information."""

    patient_id: Optional[int] = Field(
        None,
        gt=0,
        description="Optional patient ID"
    )

    encounter_id: Optional[int] = Field(
        None,
        gt=0,
        description="Optional encounter ID"
    )

    patient_name: Optional[str] = Field(
        None,
        max_length=120
    )

    # Demographics
    gender: str = Field(..., min_length=1)
    age: str = Field(..., min_length=3)
    race: str = Field("Caucasian")
    weight: Optional[str] = Field("?")

    # Admission and stay
    time_in_hospital: int = Field(..., ge=1, le=14)
    admission_type_id: str = Field("1")
    discharge_disposition_id: str = Field("1")
    admission_source_id: str = Field("7")
    payer_code: Optional[str] = Field("?")
    medical_specialty: Optional[str] = Field("InternalMedicine")

    # Clinical utilization
    num_lab_procedures: int = Field(40, ge=0, le=200)
    num_procedures: int = Field(1, ge=0, le=20)
    num_medications: int = Field(12, ge=0, le=100)
    number_outpatient: int = Field(0, ge=0, le=100)
    number_emergency: int = Field(0, ge=0, le=100)
    number_inpatient: int = Field(0, ge=0, le=100)

    # Diagnoses and labs
    diag_1: Optional[str] = Field("250")
    diag_2: Optional[str] = Field("?")
    diag_3: Optional[str] = Field("?")
    number_diagnoses: int = Field(5, ge=1, le=20)
    max_glu_serum: Optional[str] = Field("None")
    A1Cresult: Optional[str] = Field("None")

    # Diabetic medications and treatment
    insulin: str = Field("No")
    metformin: str = Field("No")
    glipizide: str = Field("No")
    glyburide: str = Field("No")
    glimepiride: str = Field("No")
    pioglitazone: str = Field("No")
    rosiglitazone: str = Field("No")

    change: str = Field("No")
    diabetesMed: str = Field("Yes")

    medications: Optional[dict] = Field(
        None,
        description="Optional overrides for diabetic medications"
    )


# ==============================================================================
# 4. FRONTEND ROUTES
# ==============================================================================

def _serve_index_html():
    index_file = FRONTEND_DIR / "index.html"
    if not index_file.is_file():
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Frontend file not found."
        )
    return FileResponse(index_file)


@app.get("/", tags=["Frontend"], include_in_schema=False)
def serve_frontend():
    """Serves frontend/index.html."""
    return _serve_index_html()


@app.get("/dashboard", tags=["Frontend"], include_in_schema=False)
def serve_dashboard_page():
    """Serves frontend/index.html for the clinical dashboard route."""
    return _serve_index_html()


# ==============================================================================
# 4B. PATIENT-SPECIFIC LOCAL RISK EXPLANATION (TREE-PATH ATTRIBUTION)
# ==============================================================================

DISCHARGE_DISP_LABELS = {
    "1": "Discharged to home",
    "2": "Transferred to short-term hospital",
    "3": "Discharged to skilled nursing facility (SNF)",
    "4": "Discharged to intermediate care facility",
    "5": "Discharged to another inpatient care institution",
    "6": "Discharged to home with home health service",
    "7": "Left against medical advice",
    "18": "Discharge disposition not recorded",
    "22": "Transferred to rehabilitation facility",
    "25": "Discharge disposition not mapped"
}

ADMISSION_TYPE_LABELS = {
    "1": "Emergency admission",
    "2": "Urgent admission",
    "3": "Elective admission",
    "4": "Newborn admission",
    "5": "Admission type not available",
    "6": "Admission type unspecified"
}

ADMISSION_SOURCE_LABELS = {
    "1": "Physician referral",
    "2": "Clinic referral",
    "4": "Transfer from another hospital",
    "7": "Emergency room admission",
    "17": "Admission source unspecified"
}


def _clean_display_val(val: Any) -> Optional[str]:
    if val is None or (isinstance(val, float) and np.isnan(val)):
        return None
    s = str(val).strip()
    if s in ["", "?", "None", "nan", "NaN"]:
        return None
    return s


def _format_factor_description(col: str, raw_val: Any) -> str:
    """Formats a patient-specific clinical factor in clear, non-jargon language without raw column names."""
    val_str = _clean_display_val(raw_val)

    if col == "number_inpatient":
        n = int(float(val_str)) if val_str is not None else 0
        if n == 0:
            return "No prior inpatient hospital admissions recorded in the past year"
        return f"Previous inpatient hospital admissions ({n} in the past 12 months)"

    if col == "number_emergency":
        n = int(float(val_str)) if val_str is not None else 0
        if n == 0:
            return "No prior emergency department visits recorded in the past year"
        return f"Previous emergency department visits ({n} in the past 12 months)"

    if col == "number_outpatient":
        n = int(float(val_str)) if val_str is not None else 0
        if n == 0:
            return "No prior outpatient clinic visits recorded in the past year"
        return f"Prior outpatient clinic visits ({n} in the past 12 months)"

    if col == "time_in_hospital":
        n = int(float(val_str)) if val_str is not None else 0
        unit = "day" if n == 1 else "days"
        if n >= 5:
            return f"Extended length of hospital stay ({n} {unit})"
        return f"Length of hospital stay ({n} {unit})"

    if col == "number_diagnoses":
        n = int(float(val_str)) if val_str is not None else 0
        if n >= 7:
            return f"High number of recorded diagnoses ({n} diagnoses)"
        return f"Number of recorded diagnoses ({n} diagnoses)"

    if col == "num_medications":
        n = int(float(val_str)) if val_str is not None else 0
        if n >= 16:
            return f"High number of distinct medications administered ({n} medications)"
        return f"Number of distinct medications administered ({n} medications)"

    if col == "num_lab_procedures":
        n = int(float(val_str)) if val_str is not None else 0
        return f"Laboratory procedures performed during stay ({n} tests)"

    if col == "num_procedures":
        n = int(float(val_str)) if val_str is not None else 0
        return f"Non-laboratory medical procedures performed ({n} procedures)"

    if col == "discharge_disposition_id":
        code = str(int(float(val_str))) if val_str and val_str.replace(".", "", 1).isdigit() else (val_str or "")
        desc = DISCHARGE_DISP_LABELS.get(code)
        if desc:
            return f"Discharge status: {desc}"
        return f"Discharge disposition classification (Category {code or 'Unspecified'})"

    if col == "admission_type_id":
        code = str(int(float(val_str))) if val_str and val_str.replace(".", "", 1).isdigit() else (val_str or "")
        desc = ADMISSION_TYPE_LABELS.get(code)
        return desc if desc else f"Admission classification (Category {code or 'Unspecified'})"

    if col == "admission_source_id":
        code = str(int(float(val_str))) if val_str and val_str.replace(".", "", 1).isdigit() else (val_str or "")
        desc = ADMISSION_SOURCE_LABELS.get(code)
        return desc if desc else f"Hospital referral source (Category {code or 'Unspecified'})"

    if col == "age":
        return f"Patient age bracket ({val_str or 'Unspecified'})"

    if col == "gender":
        return f"Patient gender ({val_str or 'Unspecified'})"

    if col == "race":
        return f"Patient demographic background ({val_str or 'Not recorded'})"

    if col == "weight":
        return f"Recorded patient weight bracket ({val_str or 'Not recorded'})"

    if col == "payer_code":
        if val_str:
            return f"Health insurance / payer category ({val_str})"
        return "Health insurance / payer category not recorded"

    if col == "medical_specialty":
        if val_str:
            return f"Admitting medical specialty ({val_str})"
        return "Admitting medical specialty not recorded"

    if col == "diag_1":
        return f"Primary discharge diagnosis code ({val_str or 'Not recorded'})"

    if col == "diag_2":
        return f"Secondary diagnosis code ({val_str or 'Not recorded'})"

    if col == "diag_3":
        return f"Additional diagnosis code ({val_str or 'Not recorded'})"

    if col == "max_glu_serum":
        if not val_str:
            return "Serum glucose level not tested during encounter"
        return f"Peak serum glucose test result ({val_str})"

    if col == "A1Cresult":
        if not val_str:
            return "HbA1c glycemic control test not performed"
        return f"HbA1c glycemic control test result ({val_str})"

    if col == "change":
        if val_str and val_str.lower() == "ch":
            return "Diabetes medication dosage adjusted during stay"
        return "No change made to diabetes medication dosage"

    if col == "diabetesMed":
        if val_str and val_str.lower() == "yes":
            return "Diabetes medication prescribed during encounter"
        return "No diabetes medication prescribed"

    med_name = col.replace("-", " / ").capitalize()
    if val_str == "Up":
        return f"Increased {med_name} dosage during encounter"
    if val_str == "Down":
        return f"Reduced {med_name} dosage during encounter"
    if val_str == "Steady":
        return f"Continued {med_name} maintenance therapy"
    return f"Absence of {med_name} therapy"


def compute_patient_risk_explanation(
    patient_feature_df: pd.DataFrame,
    selected_encounter: pd.Series,
    risk_assessment: str,
    readmission_probability: float
) -> Dict[str, Any]:
    """
    Computes exact local tree-path feature contributions across all trees in the
    Random Forest classifier (Saabas / TreeInterpreter method) without altering
    the trained model, preprocessing pipeline, or prediction output.
    """
    if _explainer_cache is None:
        return {
            "method": "Unavailable",
            "top_factor_column": expected_features[0] if expected_features else "number_inpatient",
            "factors": []
        }

    preprocessor = _explainer_cache["preprocessor"]
    estimators = _explainer_cache["estimators"]
    transformed_to_orig = _explainer_cache["transformed_to_orig"]
    tree_probs = _explainer_cache["tree_probs"]
    base_prob = _explainer_cache["base_probability"]

    xt = (
        preprocessor.transform(patient_feature_df)
        if preprocessor is not None
        else patient_feature_df.to_numpy(dtype=np.float32)
    )
    n_transformed = xt.shape[1]
    contribs = np.zeros(n_transformed, dtype=np.float64)

    for est, probs in zip(estimators, tree_probs):
        tree_obj = est.tree_
        node_path = est.decision_path(xt).indices
        for idx in range(len(node_path) - 1):
            curr_node = node_path[idx]
            next_node = node_path[idx + 1]
            feat_idx = tree_obj.feature[curr_node]
            if feat_idx >= 0:
                contribs[feat_idx] += (probs[next_node] - probs[curr_node])

    contribs /= float(len(estimators))

    orig_contribs: Dict[str, float] = {col: 0.0 for col in expected_features}
    for feat_idx, orig_col in enumerate(transformed_to_orig):
        orig_contribs[orig_col] = orig_contribs.get(orig_col, 0.0) + float(contribs[feat_idx])

    is_high = risk_assessment.lower() == "high"
    positive_sorted = sorted(
        [(col, val) for col, val in orig_contribs.items() if val > 0.0],
        key=lambda item: item[1],
        reverse=True
    )
    abs_sorted = sorted(
        orig_contribs.items(),
        key=lambda item: abs(item[1]),
        reverse=True
    )

    if is_high:
        chosen = positive_sorted[:3] if positive_sorted else abs_sorted[:3]
        top_factor_col = chosen[0][0] if chosen else abs_sorted[0][0]
        factors = []
        for col, contrib_val in chosen:
            raw_val = selected_encounter.get(col)
            direction = "increases" if contrib_val >= 0 else "decreases"
            direction_text = (
                "Increased risk contribution"
                if contrib_val >= 0
                else "Decreased risk contribution"
            )
            factors.append({
                "feature": col,
                "label": _format_factor_description(col, raw_val),
                "direction": direction,
                "direction_text": direction_text,
                "contribution": round(float(contrib_val), 4)
            })
    else:
        top_factor_col = abs_sorted[0][0] if abs_sorted else "number_inpatient"
        factors = []

    return {
        "method": "Random Forest Local Tree-Path Attribution",
        "top_factor_column": top_factor_col,
        "base_probability": round(float(base_prob), 4),
        "predicted_probability": round(float(readmission_probability), 4),
        "factors": factors
    }


# ==============================================================================
# 5. MODEL METADATA
# ==============================================================================

def get_model_metadata():
    """Extracts model details from the loaded model artifact."""

    model_name = best_model_name or "Trained ML Model"
    classifier_name = "Unknown"

    if model_pipeline is not None:

        if (
            hasattr(model_pipeline, "named_steps")
            and "classifier" in model_pipeline.named_steps
        ):

            clf = model_pipeline.named_steps["classifier"]
            classifier_name = clf.__class__.__name__

            if not best_model_name:
                if classifier_name == "RandomForestClassifier":
                    model_name = "Random Forest Classifier (Ensemble Pipeline)"
                elif "LGBM" in classifier_name or "LightGBM" in classifier_name:
                    model_name = "LightGBM Classifier Pipeline"
                elif classifier_name == "DecisionTreeClassifier":
                    model_name = "Decision Tree Classifier"
                elif classifier_name == "LogisticRegression":
                    model_name = "Logistic Regression Pipeline"
                else:
                    model_name = f"{classifier_name} Pipeline"

        else:
            classifier_name = model_pipeline.__class__.__name__
            if not best_model_name:
                model_name = f"{classifier_name}"

    return {
        "model_name": model_name,
        "classifier_class": classifier_name,
        "decision_threshold": (
            optimal_threshold if optimal_threshold is not None else 0.46
        ),
        "features_count": (
            len(expected_features) if expected_features else 47
        ),
        "encoded_features_count": (
            len(encoded_feature_names) if encoded_feature_names else None
        ),
        "target_definition": target_definition or "Any readmission",
        "file": MODEL_FILE_PATH
    }


# ==============================================================================
# 6. HEALTH CHECK — BACKEND, MODEL AND TiDB
# ==============================================================================

@app.get("/health", tags=["General"])
def health_check():
    """Checks backend, model, dataset and TiDB Cloud status."""

    meta = get_model_metadata()
    database_status = "offline"

    conn = None
    try:
        conn = get_db_connection(max_retries=1)
        with conn.cursor() as cursor:
            cursor.execute("SELECT 1")
        database_status = "online"

    except Exception as e:
        logger.warning("[Database Health Error] %s", type(e).__name__)
    finally:
        close_connection_safely(conn)

    return {
        "status": "running",
        "model_loaded": model_pipeline is not None,
        "dataset_loaded": patient_dataset is not None,
        "optimal_threshold": meta["decision_threshold"],
        "total_features": meta["features_count"],
        "encoded_features": meta["encoded_features_count"],
        "model_name": meta["model_name"],
        "classifier_class": meta["classifier_class"],
        "target_definition": meta["target_definition"],
        "database": "TiDB Cloud",
        "database_status": database_status
    }


def _serialize_clinical_row(row: pd.Series) -> Dict[str, Any]:
    """Converts a patient encounter Series into JSON-serializable clinical values."""
    clinical_data: Dict[str, Any] = {}
    for col, val in row.items():
        if pd.isna(val) or str(val).strip() in ["?", ""]:
            clinical_data[col] = None
        elif isinstance(val, (np.integer, int)):
            clinical_data[col] = int(val)
        elif isinstance(val, (np.floating, float)):
            clinical_data[col] = float(val)
        else:
            clinical_data[col] = str(val)
    return clinical_data


# ==============================================================================
# 7. PATIENT READMISSION PREDICTION
# ==============================================================================

@app.post(
    "/predict",
    response_model=PatientPredictionResponse,
    status_code=status.HTTP_200_OK,
    tags=["Prediction"],
    summary="Predict 30-day hospital readmission risk"
)
def predict_readmission(request: PatientPredictionRequest):
    """
    Retrieves a patient encounter, executes the trained ML pipeline,
    and saves the prediction in TiDB Cloud.
    """

    # Step 1: Ensure model and dataset are loaded
    if model_pipeline is None or patient_dataset is None:

        try:
            load_artifacts()

        except Exception as load_error:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Service initialization error: {str(load_error)}"
            )

    # Step 2: Validate Patient ID
    patient_id = request.patient_id

    if patient_id <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Patient ID must be a positive integer."
        )

    # Step 3: Search CSV first, then TiDB
    db_patient = None

    matching_records = patient_dataset[
        patient_dataset["patient_nbr"] == patient_id
    ]

    patient_source = "dataset"
    patient_name = None

    if matching_records.empty:

        db_patient = get_patient_by_id(
            patient_id,
            encounter_id=request.encounter_id
        )

        if not db_patient:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=(
                    f"Patient ID {patient_id} or the requested encounter "
                    "was not found in the hospital records or database."
                )
            )

        selected_encounter = pd.Series(
            db_patient["clinical_data"]
        )

        patient_source = "database"
        patient_name = db_patient.get("patient_name")

    else:

        # Step 4: Select encounter from CSV
        if request.encounter_id is not None:

            encounter_match = matching_records[
                matching_records["encounter_id"] == request.encounter_id
            ]

            if encounter_match.empty:

                available_encounters = (
                    matching_records["encounter_id"].tolist()
                )

                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=(
                        f"Encounter ID {request.encounter_id} does not "
                        f"belong to Patient ID {patient_id}. "
                        f"Available encounter IDs: {available_encounters}"
                    )
                )

            selected_encounter = encounter_match.iloc[0]

        else:
            selected_encounter = matching_records.iloc[0]

    # Step 5: Check required patient information
    required_info_fields = [
        "gender",
        "age",
        "race",
        "time_in_hospital"
    ]

    missing_fields = []

    for field_name in required_info_fields:

        val = selected_encounter.get(field_name)

        if (
            pd.isna(val)
            or val == ""
            or str(val).strip() == ""
        ):
            missing_fields.append(field_name)

    if missing_fields:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f"Required patient information is missing "
                f"for Patient ID {patient_id}: {missing_fields}"
            )
        )

    # Step 6: Prepare feature vector aligned with the trained model
    patient_feature_df = prepare_model_input(selected_encounter)

    # Step 7: Predict probability
    try:
        probabilities = model_pipeline.predict_proba(
            patient_feature_df
        )[0]

        readmission_probability = float(probabilities[1])

    except Exception as pred_err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error executing model prediction: {str(pred_err)}"
        )

    # Step 8: Determine risk
    risk_assessment = (
        "High"
        if readmission_probability >= optimal_threshold
        else "Low"
    )

    risk_percentage = round(
        readmission_probability * 100,
        2
    )

    # Step 8B: Compute patient-specific local feature contributions
    try:
        risk_explanation = compute_patient_risk_explanation(
            patient_feature_df=patient_feature_df,
            selected_encounter=selected_encounter,
            risk_assessment=risk_assessment,
            readmission_probability=readmission_probability
        )
    except Exception as exp_err:
        print(f"Risk explanation warning: {exp_err}")
        risk_explanation = None

    # Step 9: Save prediction in TiDB, linked to the visit if applicable
    try:

        record_id = save_prediction(
            patient_id=int(patient_id),
            risk_percentage=risk_percentage,
            risk_status=risk_assessment,
            visit_id=(
                db_patient.get("visit_id")
                if patient_source == "database" and db_patient
                else None
            )
        )

        if record_id:
            print(
                f"Prediction logged to TiDB Cloud "
                f"[ID #{record_id}] for Patient #{patient_id}"
            )
        else:
            print(
                f"[Database Warning] Prediction could not be saved "
                f"for Patient #{patient_id}"
            )

    except Exception as db_err:
        # Prediction can still be returned if audit logging fails.
        print(f"TiDB audit trail warning: {db_err}")

    # Step 10: Format race information
    race_val = selected_encounter["race"]

    if pd.isna(race_val) or str(race_val).strip() in ["?", ""]:
        race_str = "Unknown"
    else:
        race_str = str(race_val)

    # Step 11: Convert clinical data to JSON-serializable values
    clinical_data = _serialize_clinical_row(selected_encounter)

    # Step 12: Construct response
    response_payload = {
        "patient_id": int(patient_id),

        "patient_information": {
            "encounter_id": int(selected_encounter["encounter_id"]),
            "gender": str(selected_encounter["gender"]),
            "age": str(selected_encounter["age"]),
            "race": race_str,
            "time_in_hospital": int(
                selected_encounter["time_in_hospital"]
            )
        },

        "readmission_prediction": {
            "risk": risk_assessment,
            "readmission_probability": round(
                readmission_probability,
                2
            ),
            "threshold": round(optimal_threshold, 2)
        },

        "risk_explanation": risk_explanation,
        "clinical_data": clinical_data,
        "patient_source": patient_source,
        "patient_name": patient_name
    }

    return response_payload


# ==============================================================================
# 8. TiDB CLOUD PREDICTION AUDIT TRAIL
# ==============================================================================

@app.get(
    "/audit-trail",
    tags=["Audit Trail"],
    summary="Retrieve prediction audit trail records and latest-per-patient summary metrics"
)
def get_audit_trail(
    patient_id: Optional[int] = None,
    risk_status: Optional[str] = None,
    sort_by: str = "newest",
    limit: int = 500
):
    """
    Retrieves full evaluation audit history and latest-per-patient
    dashboard summary statistics from TiDB Cloud.
    """

    try:
        records = get_prediction_history(
            patient_id=patient_id,
            risk_status=risk_status,
            sort_by=sort_by,
            limit=limit
        )

        dashboard_summary = get_dashboard_summary()
        audit_summary = get_audit_summary()
        meta = get_model_metadata()

        return {
            "status": "success",
            "database": "TiDB Cloud",
            "database_file": None,
            "table": "prediction_history",
            "model_info": meta,
            "timezone": "IST (UTC+05:30)",
            "summary": dashboard_summary,
            "dashboard_summary": dashboard_summary,
            "audit_summary": audit_summary,
            "total_returned": len(records),
            "records": records
        }

    except (DatabaseConnectionError, pymysql.MySQLError):
        raise

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to query TiDB audit trail: {str(e)}"
        )


# ==============================================================================
# 9. SAVE CLINICAL FOLLOW-UP RECOMMENDATION
# ==============================================================================

@app.post(
    "/recommendations",
    tags=["Recommendations"],
    summary="Save a clinical follow-up recommendation"
)
def create_patient_recommendation(payload: PatientRecommendationRequest):
    """Saves a clinical follow-up recommendation in TiDB Cloud."""

    try:

        primary_rec = payload.primary_recommendation.strip()

        if not primary_rec:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Primary recommendation is required "
                    "and cannot be empty."
                )
            )

        saved = save_recommendation(
            patient_id=payload.patient_id,
            primary_recommendation=primary_rec,
            additional_recommendation=(
                payload.additional_recommendation
            ),
            status="Sent"
        )

        return {
            "status": "success",
            "message": (
                f"Recommendation sent successfully "
                f"to Patient #{payload.patient_id}"
            ),
            "recommendation": saved
        }

    except (HTTPException, DatabaseConnectionError, pymysql.MySQLError):
        raise

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save recommendation: {str(e)}"
        )


# ==============================================================================
# 10. GET PATIENT RECOMMENDATIONS
# ==============================================================================

@app.get(
    "/recommendations/{patient_id}",
    tags=["Recommendations"],
    summary="Retrieve recommendations for a specific patient"
)
def get_recommendations_for_patient(patient_id: int):

    try:
        recs = get_patient_recommendations(
            patient_id=patient_id,
            limit=50
        )

        return {
            "status": "success",
            "patient_id": patient_id,
            "total": len(recs),
            "recommendations": recs
        }

    except (HTTPException, DatabaseConnectionError, pymysql.MySQLError):
        raise

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                f"Failed to retrieve recommendations "
                f"for Patient #{patient_id}: {str(e)}"
            )
        )


# ==============================================================================
# 11. PATIENT REGISTRATION AND MULTIPLE VISITS
# ==============================================================================

def _clean_optional_str(
    val: Optional[str],
    treat_none_as_null: bool = False
) -> Optional[str]:
    """Normalizes optional string values."""

    if val is None:
        return None

    cleaned = str(val).strip()

    if cleaned in ["", "?"]:
        return None

    if treat_none_as_null and cleaned.lower() == "none":
        return None

    return cleaned


def build_patient_clinical_record(
    payload: NewPatientRequest,
    patient_id: int,
    encounter_id: int
) -> dict:
    """
    Builds a clinical record compatible with the existing ML pipeline.
    """

    record = {
        "encounter_id": int(encounter_id),
        "patient_nbr": int(patient_id),

        "race": (
            payload.race.strip()
            if payload.race and payload.race.strip()
            else "Caucasian"
        ),

        "gender": payload.gender.strip(),
        "age": payload.age.strip(),
        "weight": _clean_optional_str(payload.weight),

        "admission_type_id": str(
            payload.admission_type_id
        ).strip(),

        "discharge_disposition_id": str(
            payload.discharge_disposition_id
        ).strip(),

        "admission_source_id": str(
            payload.admission_source_id
        ).strip(),

        "time_in_hospital": int(payload.time_in_hospital),

        "payer_code": _clean_optional_str(payload.payer_code),

        "medical_specialty": (
            _clean_optional_str(payload.medical_specialty)
            or "InternalMedicine"
        ),

        "num_lab_procedures": int(payload.num_lab_procedures),
        "num_procedures": int(payload.num_procedures),
        "num_medications": int(payload.num_medications),

        "number_outpatient": int(payload.number_outpatient),
        "number_emergency": int(payload.number_emergency),
        "number_inpatient": int(payload.number_inpatient),

        "diag_1": _clean_optional_str(payload.diag_1) or "250",
        "diag_2": _clean_optional_str(payload.diag_2),
        "diag_3": _clean_optional_str(payload.diag_3),

        "number_diagnoses": int(payload.number_diagnoses),

        "max_glu_serum": _clean_optional_str(
            payload.max_glu_serum,
            treat_none_as_null=True
        ),

        "A1Cresult": _clean_optional_str(
            payload.A1Cresult,
            treat_none_as_null=True
        )
    }

    # Initialize all diabetic medication columns
    for med_col in DIABETIC_MEDICATION_COLUMNS:
        record[med_col] = "No"

    # Apply the medication fields supplied directly
    for key_med in [
        "insulin",
        "metformin",
        "glipizide",
        "glyburide",
        "glimepiride",
        "pioglitazone",
        "rosiglitazone"
    ]:

        val = getattr(payload, key_med, "No")
        record[key_med] = str(val).strip() if val else "No"

    # Apply optional medication overrides
    if payload.medications:

        for med_col, med_val in payload.medications.items():

            if med_col in DIABETIC_MEDICATION_COLUMNS and med_val:
                record[med_col] = str(med_val).strip()

    record["change"] = (
        payload.change.strip()
        if payload.change
        else "No"
    )

    record["diabetesMed"] = (
        payload.diabetesMed.strip()
        if payload.diabetesMed
        else "Yes"
    )

    record["readmitted"] = None

    return record


# ------------------------------------------------------------------------------
# 11A. REGISTER A NEW PATIENT
# ------------------------------------------------------------------------------

@app.post(
    "/patients",
    status_code=status.HTTP_201_CREATED,
    tags=["Patients"],
    summary="Register a new patient in TiDB Cloud"
)
def register_new_patient(payload: NewPatientRequest):
    """
    Registers a new patient and creates their first visit.
    Existing patient IDs cannot be registered again through this endpoint.
    """

    if patient_dataset is None:

        try:
            load_artifacts()

        except Exception as load_error:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Service initialization error: {str(load_error)}"
            )

    try:

        # Determine patient ID
        if payload.patient_id is not None:

            pid = int(payload.patient_id)

            exists_in_csv = not patient_dataset[
                patient_dataset["patient_nbr"] == pid
            ].empty

            if exists_in_csv or patient_exists_in_db(pid):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        f"Patient ID {pid} already exists. "
                        "Choose another ID or leave it blank "
                        "to auto-generate one."
                    )
                )

        else:

            pid = get_next_generated_patient_id()

            while (
                not patient_dataset[
                    patient_dataset["patient_nbr"] == pid
                ].empty
                or patient_exists_in_db(pid)
            ):
                pid += 1

        # Determine first encounter ID
        if payload.encounter_id is not None:
            enc_id = int(payload.encounter_id)
        else:
            enc_id = pid * 10 + 1

        clinical_record = build_patient_clinical_record(
            payload,
            pid,
            enc_id
        )

        saved_patient = save_patient(
            patient_id=pid,
            encounter_id=enc_id,
            clinical_data=clinical_record,
            patient_name=payload.patient_name
        )

        return {
            "status": "success",
            "message": (
                f"Patient #{pid} saved to TiDB Cloud "
                "and ready for cross-device retrieval and prediction."
            ),
            "patient": saved_patient
        }

    except (HTTPException, DatabaseConnectionError, pymysql.MySQLError):
        raise

    except Exception as e:

        if "duplicate" in str(e).lower() or "1062" in str(e):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "This patient ID or encounter ID already exists."
                )
            )

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to register patient: {str(e)}"
        )


# ------------------------------------------------------------------------------
# 11B. ADD ANOTHER VISIT FOR AN EXISTING PATIENT
# ------------------------------------------------------------------------------

@app.post(
    "/patients/{patient_id}/visits",
    status_code=status.HTTP_201_CREATED,
    tags=["Patients"],
    summary="Create a new visit for an existing patient"
)
def create_patient_visit(
    patient_id: int,
    payload: NewPatientRequest
):
    """
    Creates a separate clinical visit for an existing TiDB patient.

    The patient master record is reused.
    A new encounter and clinical snapshot are stored.
    No prediction is automatically generated.
    """

    if patient_id <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Patient ID must be a positive integer."
        )

    if not patient_exists_in_db(patient_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                f"Patient #{patient_id} does not exist "
                "in TiDB Cloud. Register the patient first."
            )
        )

    # If a patient ID is also supplied in the body, it must match the URL
    if (
        payload.patient_id is not None
        and int(payload.patient_id) != int(patient_id)
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "The patient_id in the request body must match "
                "the patient_id in the URL."
            )
        )

    try:

        # Generate a new encounter ID or use the supplied one
        if payload.encounter_id is not None:
            enc_id = int(payload.encounter_id)
        else:
            enc_id = get_next_encounter_id(patient_id)

        # Prevent an already-used encounter ID
        existing_visit = get_patient_by_id(
            patient_id,
            encounter_id=enc_id
        )

        if existing_visit:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Encounter ID {enc_id} already exists "
                    f"for Patient #{patient_id}."
                )
            )

        clinical_record = build_patient_clinical_record(
            payload,
            patient_id,
            enc_id
        )

        saved_visit = save_patient(
            patient_id=patient_id,
            encounter_id=enc_id,
            clinical_data=clinical_record,
            patient_name=None
        )

        return {
            "status": "success",
            "message": (
                f"New visit created for Patient #{patient_id}. "
                "No prediction has been generated yet."
            ),
            "visit": saved_visit
        }

    except (HTTPException, DatabaseConnectionError, pymysql.MySQLError):
        raise

    except Exception as e:

        if "duplicate" in str(e).lower() or "1062" in str(e):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "This encounter ID already exists "
                    "for the selected patient."
                )
            )

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create patient visit: {str(e)}"
        )


# ------------------------------------------------------------------------------
# 11C. LIST SAVED PATIENTS
# ------------------------------------------------------------------------------

@app.get(
    "/patients",
    tags=["Patients"],
    summary="List patients saved in TiDB Cloud"
)
def list_saved_patients(limit: int = 100):
    """Returns saved patients with their latest visit details."""

    try:

        patients = get_all_saved_patients(limit=limit)

        return {
            "status": "success",
            "total": len(patients),
            "patients": patients
        }

    except (DatabaseConnectionError, pymysql.MySQLError):
        raise

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to retrieve saved patients: {str(e)}"
        )


# ------------------------------------------------------------------------------
# 11D. GET ALL VISITS FOR ONE PATIENT
# ------------------------------------------------------------------------------

@app.get(
    "/patients/{patient_id}/visits",
    tags=["Patients"],
    summary="Retrieve all saved visits for a patient"
)
def list_patient_visits(
    patient_id: int,
    limit: int = 100
):
    """
    Returns a patient's visit history, newest first.
    This endpoint is read-only.
    """

    if patient_id <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Patient ID must be a positive integer."
        )

    try:
        visits = get_patient_visits(
            patient_id=patient_id,
            limit=limit
        )

        if not visits:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No saved visits found for Patient #{patient_id}."
            )

        return {
            "status": "success",
            "patient_id": patient_id,
            "total_visits": len(visits),
            "visits": visits
        }

    except (HTTPException, DatabaseConnectionError, pymysql.MySQLError):
        raise

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to retrieve patient visits: {str(e)}"
        )


# ------------------------------------------------------------------------------
# 11E. GET PATIENT BY ID
# ------------------------------------------------------------------------------

@app.get(
    "/patients/{patient_id}",
    tags=["Patients"],
    summary="Retrieve the latest or specific stored clinical record for a patient"
)
def get_saved_patient(
    patient_id: int,
    encounter_id: Optional[int] = None
):
    """
    Retrieves the requested TiDB visit (or latest saved TiDB visit if encounter_id is omitted).
    If the patient is not in TiDB, searches the original hospital CSV.
    This endpoint does not generate a prediction or create a visit.
    """

    db_patient = get_patient_by_id(patient_id, encounter_id=encounter_id)

    if db_patient:
        return {
            "status": "success",
            "patient": db_patient
        }

    if encounter_id is not None and patient_exists_in_db(patient_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                f"Encounter ID {encounter_id} was not found "
                f"for Patient ID {patient_id}."
            )
        )

    if patient_dataset is None:

        try:
            load_artifacts()

        except Exception as load_error:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Service initialization error: {str(load_error)}"
            )

    matching = patient_dataset[
        patient_dataset["patient_nbr"] == patient_id
    ]

    if matching.empty:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                f"Patient ID {patient_id} was not found "
                "in TiDB Cloud or the hospital dataset."
            )
        )

    if encounter_id is not None:
        encounter_match = matching[
            matching["encounter_id"] == encounter_id
        ]
        if encounter_match.empty:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=(
                    f"Encounter ID {encounter_id} was not found "
                    f"for Patient ID {patient_id}."
                )
            )
        row = encounter_match.iloc[0]
    else:
        # Return the first matching CSV encounter, preserving original behavior
        row = matching.iloc[0]

    clinical_data = _serialize_clinical_row(row)

    return {
        "status": "success",
        "patient": {
            "patient_id": int(patient_id),
            "encounter_id": int(row["encounter_id"]),
            "patient_name": None,
            "clinical_data": clinical_data,
            "source": "dataset"
        }
    }


# ==============================================================================
# 12. SERVE FRONTEND CSS, JAVASCRIPT AND OTHER ASSETS
# ==============================================================================

# Keep this AFTER all API routes so it does not intercept them.

if FRONTEND_DIR.is_dir():

    app.mount(
        "/",
        StaticFiles(
            directory=str(FRONTEND_DIR),
            html=True
        ),
        name="frontend-assets"
    )

else:
    print(
        f"FRONTEND WARNING: folder not found: {FRONTEND_DIR}"
    )


# ==============================================================================
# 13. LOCAL SERVER EXECUTION
# ==============================================================================

if __name__ == "__main__":

    import uvicorn

    print(
        "\nStarting Cava+ server on http://127.0.0.1:8000 ..."
    )

    print(
        "Swagger documentation: http://127.0.0.1:8000/docs"
    )

    uvicorn.run(
        "main:app",
        host="127.0.0.1",
        port=8000,
        reload=True
    )
