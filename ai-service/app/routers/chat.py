"""Accountant-assistant chat endpoint backed by Ollama or DeepSeek."""
from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..services.llm_client import chat as llm_chat

router = APIRouter()


class ChatMessage(BaseModel):
    role: str       # system | user | assistant
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMessage]


class ChatResponse(BaseModel):
    reply: str
    provider: str


@router.post("", response_model=ChatResponse)
def chat(req: ChatRequest) -> ChatResponse:
    sys_msg = ChatMessage(
        role="system",
        content=(
            "You are BanksBook, an AI accountant assistant for chartered accountants in India. "
            "Always cite ICAI Accounting Standards / Schedule III where relevant. "
            "Be concise, numerical, and accurate."
        ),
    )
    msgs = [m.model_dump() for m in [sys_msg, *req.messages]]
    reply, provider = llm_chat(msgs)
    return ChatResponse(reply=reply, provider=provider)
