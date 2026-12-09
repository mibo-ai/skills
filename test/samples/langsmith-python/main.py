import os

from langchain_core.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.prebuilt import create_react_agent


@tool
def get_order_status(order_id: str) -> str:
    """Look up the status of an order."""
    return f"Order {order_id} status: shipped"


model = ChatOpenAI(
    model="fake-model",
    base_url=os.environ["OPENAI_BASE_URL"],
    api_key=os.environ["OPENAI_API_KEY"],
)
agent = create_react_agent(model, [get_order_status])
result = agent.invoke({"messages": [("user", "Where is order A-1001?")]})
print(result["messages"][-1].content)
