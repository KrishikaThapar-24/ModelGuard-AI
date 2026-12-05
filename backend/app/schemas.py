from typing import Literal, Optional

from pydantic import BaseModel, Field


class TrainRequest(BaseModel):
    dataset_id: str
    model_type: Literal["logistic_regression", "random_forest"] = "logistic_regression"
    test_size: float = Field(default=0.25, ge=0.1, le=0.4)
    random_state: int = 42
    time_column: Optional[str] = None
    group_column: Optional[str] = None
    target: Optional[str] = None
    actor: Optional[str] = None


class ValidateRequest(BaseModel):
    model_id: str
    threshold: float = Field(default=0.5, ge=0.01, le=0.99)
    group_column: Optional[str] = None
    actor: Optional[str] = None


class ReviewRequest(BaseModel):
    reviewer: str = Field(min_length=2, max_length=100)
    decision: Literal["approved", "rejected", "needs_changes"]
    notes: str = Field(default="", max_length=4000)