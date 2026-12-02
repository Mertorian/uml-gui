(function (U) {
  U.EXAMPLES = {
    'Class diagram — shop': `@startuml
title Online Shop

package "Domain" {
  abstract class User {
    -id : UUID
    #email : String
    +login(password : String) : bool
    {abstract} +role() : String
  }

  class Customer {
    -address : Address
    +placeOrder(cart : Cart) : Order
  }

  class Admin {
    +role() : String
    +ban(user : User)
  }

  class Order {
    -id : UUID
    -status : OrderStatus
    +total() : Money
  }

  class OrderLine {
    -qty : int
    -price : Money
  }

  enum OrderStatus {
    NEW
    PAID
    SHIPPED
    CANCELLED
  }
}

package "Catalog" {
  class Product {
    -sku : String
    -name : String
    -price : Money
  }
  interface Searchable {
    +search(q : String) : List<Product>
  }
}

User <|-- Customer
User <|-- Admin
Customer "1" --> "*" Order : places
Order *-- "1..*" OrderLine
OrderLine --> Product
Order ..> OrderStatus
Product ..|> Searchable

note right of Order
  Totals are computed
  from order lines
end note
@enduml
`,
    'Use cases — ATM': `@startuml
left to right direction
actor Customer
actor "Bank Staff" as Staff

rectangle ATM {
  usecase (Withdraw cash) as UC1
  usecase (Check balance) as UC2
  usecase (Deposit) as UC3
  usecase (Authenticate) as Auth
  usecase (Refill machine) as UC4
}

Customer --> UC1
Customer --> UC2
Customer --> UC3
UC1 ..> Auth : <<include>>
UC2 ..> Auth : <<include>>
UC3 ..> Auth : <<include>>
Staff --> UC4
@enduml
`,
    'Components — web app': `@startuml
package "Frontend" {
  component "Web App" as Web
  component "Mobile App" as Mobile
}

node "API Server" {
  component Gateway
  component "Auth Service" as Auth
  component "Order Service" as Orders
}

database "Postgres" as DB
queue "Event Bus" as Bus
cloud "Payment Provider" as Pay

Web --> Gateway : HTTPS
Mobile --> Gateway : HTTPS
Gateway --> Auth
Gateway --> Orders
Orders --> DB
Auth --> DB
Orders -[#e5534b]-> Pay : charge
Orders ..> Bus : publish
@enduml
`,
  };
})(window.U);
